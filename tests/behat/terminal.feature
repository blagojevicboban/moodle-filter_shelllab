@filter @filter_shelllab
Feature: Render a ShellLab terminal in a Moodle page
  As a student
  In order to practise Linux and Git commands
  I need embedded ShellLab exercises to render as interactive terminals

  Background:
    Given the following "users" exist:
      | username |
      | student  |
    And the following "courses" exist:
      | fullname | shortname | category |
      | Course 1 | C1        | 0        |
    And the following "course enrolments" exist:
      | user    | course | role    |
      | student | C1     | student |
    And the "shelllab" filter is "on"
    And the following "activities" exist:
      | activity | course | name       | intro | content                                                                                        |
      | page     | C1     | Linux page | Intro | <div class="shelllab-embed" data-shelllab="1" data-config='{"schema":"shelllab-v1","preset":"first-steps"}'></div> |

  @javascript
  Scenario: Student sees the interactive ShellLab terminal on the page
    When I am on the "Linux page" "page activity" page logged in as student
    Then "[data-region='shelllab']" "css_element" should exist
    And "[data-region='input']" "css_element" should exist
