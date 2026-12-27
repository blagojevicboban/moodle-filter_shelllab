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
 * Privacy provider tests for filter_shelllab.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace filter_shelllab\privacy;

use core_privacy\local\metadata\collection;
use core_privacy\local\request\approved_contextlist;
use core_privacy\local\request\approved_userlist;
use core_privacy\local\request\userlist;
use core_privacy\local\request\writer;
use core_privacy\tests\provider_testcase;

/**
 * Unit tests for filter_shelllab privacy provider.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \filter_shelllab\privacy\provider
 */
final class provider_test extends provider_testcase {
    /**
     * Metadata describes both filter_shelllab_work and filter_shelllab_live.
     */
    public function test_get_metadata(): void {
        $collection = new collection('filter_shelllab');
        $collection = provider::get_metadata($collection);
        $names = array_map(fn($item) => $item->get_name(), $collection->get_collection());
        $this->assertContains('filter_shelllab_work', $names);
        $this->assertContains('filter_shelllab_live', $names);
    }

    /**
     * Context lookup, user lookup, export and deletion cover work and live tables.
     */
    public function test_export_and_delete(): void {
        global $DB;
        $this->resetAfterTest();

        $course = $this->getDataGenerator()->create_course();
        $context = \context_course::instance($course->id);
        $u1 = $this->getDataGenerator()->create_user();
        $u2 = $this->getDataGenerator()->create_user();

        $DB->insert_record('filter_shelllab_work', (object) [
            'contextid' => $context->id,
            'workkey' => 'ex1',
            'userid' => $u1->id,
            'state' => '{"h":["ls"]}',
            'timemodified' => time(),
        ]);
        $DB->insert_record('filter_shelllab_work', (object) [
            'contextid' => $context->id,
            'workkey' => 'ex1',
            'userid' => $u2->id,
            'state' => '{"h":["pwd"]}',
            'timemodified' => time(),
        ]);
        $DB->insert_record('filter_shelllab_live', (object) [
            'contextid' => $context->id,
            'workkey' => 'ex1',
            'userid' => $u1->id,
            'state' => '{"h":["git status"]}',
            'extra' => '',
            'seq' => 1,
            'followminute' => 0,
            'followcount' => 0,
            'followers' => 0,
            'timemodified' => time(),
        ]);

        // Contexts for user 1.
        $contextlist = provider::get_contexts_for_userid($u1->id);
        $this->assertEquals([$context->id], $contextlist->get_contextids());

        // Users in context.
        $userlist = new userlist($context, 'filter_shelllab');
        provider::get_users_in_context($userlist);
        $userids = $userlist->get_userids();
        sort($userids);
        $expected = [(int) $u1->id, (int) $u2->id];
        sort($expected);
        $this->assertEquals($expected, array_map('intval', $userids));

        // Export user 1 data.
        $approved = new approved_contextlist($u1, 'filter_shelllab', [$context->id]);
        provider::export_user_data($approved);
        $writer = writer::with_context($context);
        $this->assertTrue($writer->has_any_data());

        // Delete data for user 1 only.
        provider::delete_data_for_user($approved);
        $this->assertFalse($DB->record_exists('filter_shelllab_work', ['userid' => $u1->id]));
        $this->assertFalse($DB->record_exists('filter_shelllab_live', ['userid' => $u1->id]));
        $this->assertTrue($DB->record_exists('filter_shelllab_work', ['userid' => $u2->id]));

        // Delete data for users list.
        $approvedusers = new approved_userlist($context, 'filter_shelllab', [$u2->id]);
        provider::delete_data_for_users($approvedusers);
        $this->assertFalse($DB->record_exists('filter_shelllab_work', ['userid' => $u2->id]));

        // Delete all users in context.
        $DB->insert_record('filter_shelllab_work', (object) [
            'contextid' => $context->id,
            'workkey' => 'ex2',
            'userid' => $u2->id,
            'state' => '{"h":["id"]}',
            'timemodified' => time(),
        ]);
        provider::delete_data_for_all_users_in_context($context);
        $this->assertSame(0, $DB->count_records('filter_shelllab_work', ['contextid' => $context->id]));
    }
}
