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

/**
 * Unit tests for class view, follow the teacher, orphan cleanup and observer in filter_shelllab.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace filter_shelllab;

use core_external\external_api;
use filter_shelllab\external\get_class_work;
use filter_shelllab\external\get_my_work;
use filter_shelllab\external\live;
use filter_shelllab\external\save_work;
use filter_shelllab\task\cleanup_work;

/**
 * Unit tests for filter_shelllab external services, observer and cleanup task.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \filter_shelllab\external\save_work
 * @covers     \filter_shelllab\external\get_my_work
 * @covers     \filter_shelllab\external\get_class_work
 * @covers     \filter_shelllab\external\live
 * @covers     \filter_shelllab\observer
 * @covers     \filter_shelllab\task\cleanup_work
 */
final class class_live_test extends \advanced_testcase {
    /**
     * Students save and reload their work; teachers see class copies.
     */
    public function test_save_get_and_class_work(): void {
        $this->resetAfterTest();

        $course = $this->getDataGenerator()->create_course();
        $context = \context_course::instance($course->id);
        $teacher = $this->getDataGenerator()->create_and_enrol($course, 'editingteacher');
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $idle = $this->getDataGenerator()->create_and_enrol($course, 'student');

        $this->setUser($student);
        $res = save_work::execute($context->id, 'ex1', '{"h":["ls -la"]}');
        $this->assertTrue($res['saved']);

        $mine = get_my_work::execute($context->id, 'ex1');
        $this->assertSame('{"h":["ls -la"]}', $mine['state']);
        $this->assertGreaterThan(0, $mine['timemodified']);

        $this->setUser($teacher);
        $class = external_api::clean_returnvalue(
            get_class_work::execute_returns(),
            get_class_work::execute($context->id, 'ex1')
        );
        $this->assertCount(1, $class['copies']);
        $this->assertSame((int) $student->id, $class['copies'][0]['userid']);
        // The student without a copy is listed as not started; the teacher is not.
        $this->assertSame([(int) $idle->id], array_column($class['notstarted'], 'userid'));

        // Empty state removes the student's copy.
        $this->setUser($student);
        $removed = save_work::execute($context->id, 'ex1', '');
        $this->assertFalse($removed['saved']);
        $this->assertSame('', get_my_work::execute($context->id, 'ex1')['state']);
    }

    /**
     * With separate groups a teacher gets the students of their own group, also when other groups fill the limit.
     */
    public function test_class_work_separate_groups(): void {
        global $DB;
        $this->resetAfterTest();

        $generator = $this->getDataGenerator();
        $course = $generator->create_course(['groupmode' => SEPARATEGROUPS, 'groupmodeforce' => 1]);
        $context = \context_course::instance($course->id);
        $teacher = $generator->create_and_enrol($course, 'teacher');
        $student = $generator->create_and_enrol($course, 'student');
        $idle = $generator->create_and_enrol($course, 'student');
        $generator->create_and_enrol($course, 'student');
        $group = $generator->create_group(['courseid' => $course->id]);
        foreach ([$teacher, $student, $idle] as $user) {
            $generator->create_group_member(['groupid' => $group->id, 'userid' => $user->id]);
        }

        $row = ['contextid' => $context->id, 'workkey' => 'ex1', 'state' => '{"h":["pwd"]}'];
        $rows = [(object) ($row + ['userid' => $student->id, 'timemodified' => time() - HOURSECS])];
        // Newer copies of users outside the group, as many as the service returns at most.
        for ($i = 1; $i <= get_class_work::MAX_COPIES; $i++) {
            $rows[] = (object) ($row + ['userid' => $student->id + 1000 + $i, 'timemodified' => time()]);
        }
        $DB->insert_records('filter_shelllab_work', $rows);

        $this->setUser($teacher);
        $class = external_api::clean_returnvalue(
            get_class_work::execute_returns(),
            get_class_work::execute($context->id, 'ex1')
        );
        $this->assertSame([(int) $student->id], array_column($class['copies'], 'userid'));
        $this->assertSame([(int) $idle->id], array_column($class['notstarted'], 'userid'));
    }

    /**
     * Teacher broadcasts live state and student polls it until the broadcast ends.
     */
    public function test_live_broadcast_and_follow(): void {
        $this->resetAfterTest();

        $course = $this->getDataGenerator()->create_course();
        $context = \context_course::instance($course->id);
        $teacher = $this->getDataGenerator()->create_and_enrol($course, 'editingteacher');
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');

        $this->setUser($teacher);
        $pub = live::publish($context->id, 'ex1', '{"h":["git init"]}', '', false);
        $this->assertSame(1, $pub['seq']);

        $this->setUser($student);
        $got = live::get($context->id, 'ex1', 0, true);
        $this->assertTrue($got['live']);
        $this->assertFalse($got['unchanged']);
        $this->assertSame(1, $got['seq']);
        $this->assertSame('{"h":["git init"]}', $got['state']);

        // Polling with the same seq reports unchanged.
        $same = live::get($context->id, 'ex1', 1, true);
        $this->assertTrue($same['live']);
        $this->assertTrue($same['unchanged']);

        // Ending the broadcast removes the live row.
        $this->setUser($teacher);
        $end = live::publish($context->id, 'ex1', '', '', true);
        $this->assertSame(0, $end['seq']);

        $this->setUser($student);
        $after = live::get($context->id, 'ex1', 0, false);
        $this->assertFalse($after['live']);
    }

    /**
     * Orphaned work rows and expired live broadcasts are cleaned up by observer and scheduled task.
     */
    public function test_observer_and_cleanup_task(): void {
        global $DB;
        $this->resetAfterTest();

        $course = $this->getDataGenerator()->create_course();
        $context = \context_course::instance($course->id);
        $user = $this->getDataGenerator()->create_user();

        $DB->insert_record('filter_shelllab_work', (object) [
            'contextid' => 99999999,
            'workkey' => 'orphan',
            'userid' => $user->id,
            'state' => '{"h":["pwd"]}',
            'timemodified' => time(),
        ]);
        $DB->insert_record('filter_shelllab_live', (object) [
            'contextid' => $context->id,
            'workkey' => 'stale',
            'userid' => $user->id,
            'state' => '{"h":["ls"]}',
            'extra' => '',
            'seq' => 1,
            'followminute' => 0,
            'followcount' => 0,
            'followers' => 0,
            'timemodified' => time() - live::ALIVE - 60,
        ]);

        observer::remove_orphans();
        $this->assertFalse($DB->record_exists('filter_shelllab_work', ['workkey' => 'orphan']));

        $task = new cleanup_work();
        $this->assertNotEmpty($task->get_name());
        $task->execute();
        $this->assertFalse($DB->record_exists('filter_shelllab_live', ['workkey' => 'stale']));
    }
}
