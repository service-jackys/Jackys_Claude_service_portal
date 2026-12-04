/* Service job cards: TAT (turnaround time) -- pure helpers shared by the portal and its unit test
 * (tests/unit/job-card-tat.test.ts). No DOM, no network.
 *
 * TAT runs from the time the job card was created. While the job is running it counts to "now".
 * A finished job stops counting. Finished means: status Completed or Cancelled, job status
 * Repair Completed / BER / Rejected / Cancelled, or final status Delivered.
 * The stop time is the first of these that exists: finalizedAt, finalStatusAt, updatedAt.
 *
 * Colour bands (hours): green up to 72, yellow up to 120 (5 days), amber up to 168 (7 days), red above.
 * A finished job keeps its band name but is shown grey.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JdTat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var HOUR = 3600000;
  var FINISHED_JOB_STATUSES = ['Repair Completed', 'BER', 'Rejected', 'Cancelled'];
  var BANDS = [
    { key: 'green', cls: 'g', label: 'Green', upTo: 72, text: 'up to 72 hours' },
    { key: 'yellow', cls: 'y', label: 'Yellow', upTo: 120, text: '72 hours to 5 days' },
    { key: 'amber', cls: 'a', label: 'Amber', upTo: 168, text: '5 to 7 days' },
    { key: 'red', cls: 'r', label: 'Red', upTo: Infinity, text: 'more than 7 days' },
  ];

  function isFinished(card) {
    return (
      card.status === 'Completed' ||
      card.status === 'Cancelled' ||
      card.finalStatus === 'Delivered' ||
      FINISHED_JOB_STATUSES.indexOf(card.jobFinalStatus) !== -1
    );
  }

  function bandFor(hours) {
    for (var i = 0; i < BANDS.length; i++) if (hours <= BANDS[i].upTo) return BANDS[i];
    return BANDS[BANDS.length - 1];
  }

  /** "9d 3h", "7h" or "<1h". */
  function format(hours) {
    var whole = Math.floor(hours);
    if (whole < 1) return '<1h';
    var days = Math.floor(whole / 24);
    var rest = whole % 24;
    return days > 0 ? days + 'd ' + rest + 'h' : rest + 'h';
  }

  /** TAT of one job card at time `now` (a Date or milliseconds). null when the card has no start time. */
  function compute(card, now) {
    var start = card && card.createdAt ? new Date(card.createdAt).getTime() : NaN;
    if (isNaN(start)) return null;
    var finished = isFinished(card);
    var endSource = finished ? card.finalizedAt || card.finalStatusAt || card.updatedAt : null;
    var end = endSource ? new Date(endSource).getTime() : new Date(now).getTime();
    if (isNaN(end) || end < start) end = Math.max(start, new Date(now).getTime());
    var hours = (end - start) / HOUR;
    var band = bandFor(hours);
    return {
      finished: finished,
      hours: hours,
      wholeHours: Math.floor(hours),
      text: format(hours),
      band: band,
      startedAt: new Date(start).toISOString(),
      endedAt: finished ? new Date(end).toISOString() : null,
    };
  }

  return {
    HOUR: HOUR,
    BANDS: BANDS,
    FINISHED_JOB_STATUSES: FINISHED_JOB_STATUSES,
    isFinished: isFinished,
    bandFor: bandFor,
    format: format,
    compute: compute,
  };
});
