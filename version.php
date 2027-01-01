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
 * ShellLab Linux and Git terminal filter version details.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

$plugin->component = 'filter_shelllab';
$plugin->version   = 2027010100;
$plugin->requires  = 2024100700; // Moodle 4.5.
$plugin->supported = [405, 503];
$plugin->maturity  = MATURITY_STABLE;
$plugin->release   = '1.0.0';
$plugin->source    = 'https://github.com/blagojevicboban/moodle-filter_shelllab';
$plugin->tracker   = 'https://github.com/blagojevicboban/moodle-filter_shelllab/issues';
