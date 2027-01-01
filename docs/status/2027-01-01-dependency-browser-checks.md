# Keyboard and Usage checks for the dependency update

Date: 2027-01-01

The sidebar and patient refresh tests use Tab to check keyboard tooltips after a click. The desktop browser check also confirms that Escape closes the tooltip and leaves focus on the link.

The Usage chart check uses the calendar API's Puerto Rico date to distinguish January in progress from a completed January. Fixed cases cover January 31 and February 1. These changes affect tests only.
