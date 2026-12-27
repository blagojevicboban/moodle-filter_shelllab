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

namespace filter_shelllab;

/**
 * Unit tests for the ShellLab filter.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \filter_shelllab\text_filter
 */
final class text_filter_test extends \advanced_testcase {
    /**
     * Run the filter on a text in a fresh page.
     *
     * @param string $text
     * @return array [filtered text, JavaScript the page requires]
     */
    private function filter_text(string $text): array {
        global $PAGE;
        $this->resetAfterTest();
        $PAGE = new \moodle_page();
        $PAGE->set_url('/');
        $PAGE->set_context(\context_system::instance());
        $filter = new text_filter(\context_system::instance(), []);
        $filtered = $filter->filter($text);
        return [$filtered, $PAGE->requires->get_end_code()];
    }

    /**
     * Text without a ShellLab exercise is left untouched and loads no JavaScript.
     */
    public function test_plain_text(): void {
        [$filtered, $js] = $this->filter_text('<p>No exercise here.</p>');
        $this->assertSame('<p>No exercise here.</p>', $filtered);
        $this->assertStringNotContainsString('filter_shelllab/viewer', $js);
    }

    /**
     * Text containing data-shelllab keeps its markup and loads filter_shelllab/viewer.
     */
    public function test_exercise_loads_viewer(): void {
        $text = '<div class="shelllab-embed" data-shelllab="1" data-config="{&quot;schema&quot;:&quot;shelllab-v1&quot;}"></div>';
        [$filtered, $js] = $this->filter_text($text);
        $this->assertSame($text, $filtered);
        $this->assertStringContainsString('filter_shelllab/viewer', $js);
    }

    /**
     * Multiple exercises on the same page schedule filter_shelllab/viewer only once.
     */
    public function test_deduplicates_viewer_init_per_page(): void {
        global $PAGE;
        $this->resetAfterTest();
        $PAGE = new \moodle_page();
        $PAGE->set_url('/');
        $PAGE->set_context(\context_system::instance());
        $filter = new text_filter(\context_system::instance(), []);
        $text = '<div class="shelllab-embed" data-shelllab="1" data-config="{&quot;schema&quot;:&quot;shelllab-v1&quot;}"></div>';
        $filter->filter($text);
        $filter->filter($text);
        $js = $PAGE->requires->get_end_code();
        $this->assertSame(1, substr_count($js, "require(['filter_shelllab/viewer']"));
    }
}
