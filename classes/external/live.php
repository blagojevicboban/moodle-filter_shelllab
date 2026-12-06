<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace filter_shelllab\external;

use core_external\external_api;
use core_external\external_function_parameters;
use core_external\external_single_structure;
use core_external\external_value;

/**
 * Follow the teacher: the teacher's broadcast of an exercise (live_publish) and the newest broadcast for the students
 * (live_get). Short web service calls and polling, so it works on every Moodle host; one row per exercise and teacher,
 * removed when the broadcast ends or by the cleanup task two hours after its last change.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class live extends external_api {
    /** Seconds after the last change that a broadcast still counts. */
    const ALIVE = 7200;

    /** Largest work or extra that is broadcast, in bytes. */
    const MAX_SIZE = 524288;

    /** Polls of one follower per minute (every 1.5 seconds), to turn the count of polls into followers. */
    const POLLS_PER_MINUTE = 40;

    /**
     * Parameters of publish.
     *
     * @return external_function_parameters
     */
    public static function publish_parameters(): external_function_parameters {
        return new external_function_parameters([
            'contextid' => new external_value(PARAM_INT, 'Context of the page with the exercise'),
            'workkey' => new external_value(PARAM_ALPHANUMEXT, 'Which exercise of the page'),
            'state' => new external_value(PARAM_RAW, 'The teacher\'s work (JSON)'),
            'extra' => new external_value(PARAM_RAW, 'The step of the run (JSON), empty for none', VALUE_DEFAULT, ''),
            'ended' => new external_value(PARAM_BOOL, 'The broadcast ends', VALUE_DEFAULT, false),
        ]);
    }

    /**
     * Keep the teacher's algorithm for the followers, or end the broadcast.
     *
     * @param int $contextid
     * @param string $workkey
     * @param string $state
     * @param string $extra
     * @param bool $ended
     * @return array
     */
    public static function publish(
        int $contextid,
        string $workkey,
        string $state,
        string $extra = '',
        bool $ended = false
    ): array {
        global $DB, $USER;
        $params = self::validate_parameters(self::publish_parameters(), compact(
            'contextid',
            'workkey',
            'state',
            'extra',
            'ended'
        ));
        $context = \context::instance_by_id($params['contextid']);
        self::validate_context($context);
        require_capability('filter/shelllab:broadcast', $context);
        $where = ['contextid' => $context->id, 'workkey' => substr($params['workkey'], 0, 64), 'userid' => $USER->id];
        $record = $DB->get_record('filter_shelllab_live', $where);
        if ($params['ended']) {
            $DB->delete_records('filter_shelllab_live', $where);
            return ['seq' => 0, 'followers' => 0];
        }
        if (strlen($params['state']) > self::MAX_SIZE || strlen($params['extra']) > self::MAX_SIZE) {
            throw new \invalid_parameter_exception('The algorithm is too long');
        }
        $fields = ['state' => $params['state'], 'extra' => $params['extra'], 'timemodified' => time()];
        if ($record) {
            $record = (object) ($fields + (array) $record);
            $record->seq++;
            $DB->update_record('filter_shelllab_live', $record);
        } else {
            $record = (object) ($where + $fields + ['seq' => 1, 'followminute' => 0, 'followcount' => 0, 'followers' => 0]);
            $record->id = $DB->insert_record('filter_shelllab_live', $record);
        }
        return ['seq' => (int) $record->seq, 'followers' => (int) $record->followers];
    }

    /**
     * What publish returns.
     *
     * @return external_single_structure
     */
    public static function publish_returns(): external_single_structure {
        return new external_single_structure([
            'seq' => new external_value(PARAM_INT, 'Number of the change, 0 when the broadcast ended'),
            'followers' => new external_value(PARAM_INT, 'About how many students followed in the last minute'),
        ]);
    }

    /**
     * Parameters of get.
     *
     * @return external_function_parameters
     */
    public static function get_parameters(): external_function_parameters {
        return new external_function_parameters([
            'contextid' => new external_value(PARAM_INT, 'Context of the page with the exercise'),
            'workkey' => new external_value(PARAM_ALPHANUMEXT, 'Which exercise of the page'),
            'since' => new external_value(PARAM_INT, 'The number of the change the student has', VALUE_DEFAULT, 0),
            'following' => new external_value(PARAM_BOOL, 'The student follows the broadcast', VALUE_DEFAULT, false),
        ]);
    }

    /**
     * The newest broadcast of an exercise (of a teacher of one of the student's groups with separate groups).
     *
     * @param int $contextid
     * @param string $workkey
     * @param int $since
     * @param bool $following
     * @return array
     */
    public static function get(int $contextid, string $workkey, int $since = 0, bool $following = false): array {
        global $DB, $USER;
        $params = self::validate_parameters(self::get_parameters(), compact('contextid', 'workkey', 'since', 'following'));
        $context = \context::instance_by_id($params['contextid']);
        self::validate_context($context);
        $none = ['live' => false, 'unchanged' => false, 'seq' => 0, 'state' => '', 'extra' => '',
            'teacher' => ''];
        $records = $DB->get_records_select('filter_shelllab_live', 'contextid = :contextid AND workkey = :workkey AND '
            . 'timemodified > :after', ['contextid' => $context->id, 'workkey' => substr($params['workkey'], 0, 64),
            'after' => time() - self::ALIVE], 'timemodified DESC');
        $record = self::visible($records, $context);
        if (!$record) {
            return $none;
        }
        if ($params['following'] && (int) $record->userid !== (int) $USER->id) {
            self::count_follower($record);
        }
        if ((int) $record->seq === $params['since']) {
            return ['live' => true, 'unchanged' => true, 'seq' => (int) $record->seq] + $none;
        }
        $teacher = $DB->get_record('user', ['id' => $record->userid]);
        return ['live' => true, 'unchanged' => false, 'seq' => (int) $record->seq, 'state' => $record->state,
            'extra' => $record->extra, 'teacher' => $teacher ? fullname($teacher) : ''];
    }

    /**
     * The newest broadcast the user may follow: with separate groups only one of a teacher who shares a group.
     *
     * @param array $records newest first
     * @param \context $context
     * @return \stdClass|null
     */
    protected static function visible(array $records, \context $context): ?\stdClass {
        global $USER;
        if (!$records) {
            return null;
        }
        $cm = $context->contextlevel === CONTEXT_MODULE ? get_coursemodule_from_id('', $context->instanceid) : null;
        if (!$cm || self::group_mode($cm) != SEPARATEGROUPS || has_capability('moodle/site:accessallgroups', $context)) {
            return reset($records);
        }
        $mine = array_values(groups_get_user_groups($cm->course, $USER->id)[0] ?? []);
        foreach ($records as $record) {
            $theirs = array_values(groups_get_user_groups($cm->course, $record->userid)[0] ?? []);
            if (array_intersect($mine, $theirs)) {
                return $record;
            }
        }
        return null;
    }

    /**
     * The group mode of an exercise: of its activity, or of the course for activities without groups (a page).
     *
     * @param \stdClass $cm
     * @return int
     */
    protected static function group_mode(\stdClass $cm): int {
        if (plugin_supports('mod', $cm->modname, FEATURE_GROUPS, false)) {
            return (int) groups_get_activity_groupmode($cm);
        }
        return (int) get_course($cm->course)->groupmode;
    }

    /**
     * Count a poll of a follower in the minute it is in; the count of the minute before gives the followers.
     *
     * @param \stdClass $record
     */
    protected static function count_follower(\stdClass $record): void {
        global $DB;
        $minute = intdiv(time(), 60);
        if ((int) $record->followminute === $minute) {
            $DB->execute('UPDATE {filter_shelllab_live} SET followcount = followcount + 1 WHERE id = ?', [$record->id]);
            return;
        }
        $followers = (int) $record->followminute === $minute - 1
            ? (int) ceil($record->followcount / self::POLLS_PER_MINUTE) : 0;
        $DB->update_record('filter_shelllab_live', (object) ['id' => $record->id, 'followminute' => $minute,
            'followcount' => 1, 'followers' => $followers]);
    }

    /**
     * What get returns.
     *
     * @return external_single_structure
     */
    public static function get_returns(): external_single_structure {
        return new external_single_structure([
            'live' => new external_value(PARAM_BOOL, 'A teacher broadcasts this exercise'),
            'unchanged' => new external_value(PARAM_BOOL, 'Nothing changed since the given number'),
            'seq' => new external_value(PARAM_INT, 'Number of the change'),
            'state' => new external_value(PARAM_RAW, 'The teacher\'s work (JSON)'),
            'extra' => new external_value(PARAM_RAW, 'The step of the run (JSON), empty for none'),
            'teacher' => new external_value(PARAM_TEXT, 'The name of the teacher'),
        ]);
    }
}
