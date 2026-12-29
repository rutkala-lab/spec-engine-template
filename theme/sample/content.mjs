// An invented start page: a group that measures a harbour. No real product, person or figure.
export const NAME = "tidewater";
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const year = (id, label, values) => ({ id, label, points: values.map((y, i) => ({ x: `2026-${String(i + 1).padStart(2, "0")}`, y })) });
export const chart = {
  type: "line-highlight",
  lang: "en",
  unit: { symbol: "°C", decimals: 1 },
  ariaLabel: "The harbour was warmest in August, 19.8 °C, and 1.1 degrees warmer than the open sea.",
  formatPeriod: (p) => MONTHS[Number(p.slice(5)) - 1],
  series: [
    { ...year("in", "Harbour", [4.1, 3.6, 4.4, 7.2, 11.3, 15.6, 18.9, 19.8, 17.2, 13.1, 9.0, 6.2]), role: "series" },
    { ...year("out", "Open sea", [5.0, 4.2, 4.0, 5.9, 9.4, 13.8, 17.4, 18.7, 16.9, 13.6, 10.1, 7.4]), role: "series" },
  ],
};
export const figures = [
  ["Water today", "6.2 °C", "0.3 less than a week ago"],
  ["Clear to a depth of", "4.5 m", "the best December so far"],
  ["Readings this year", "2,184", "by 41 volunteers"],
];
export const guides = [
  ["For swimmers", "Which mornings are warm enough, how clear the water is, and where the current runs.", "Read the swimmers' page"],
  ["For sailors", "Wind and water level on every pier, with the hour of the next high water.", "See the four piers"],
  ["For schools", "A half day at the pier with a thermometer, a disc on a rope and a table to fill in.", "Plan a visit"],
];
export const news = [
  ["19 Dec", "The harbour stayed clear", "for a third week, down to 4.5 metres.", "East pier"],
  ["12 Dec", "The new buoy sends its readings", "every ten minutes, also at night.", "Harbour mouth"],
  ["2 Dec", "November was the warmest", "since the first reading in 2009.", "All piers"],
];
export const questions = [
  ["Who measures the water?", "Volunteers read the instruments twice a day. A buoy at the harbour mouth adds a reading every ten minutes."],
  ["May I use the readings?", "Yes, all of them, when you name tidewater."],
  ["What happens when a reading is wrong?", "It stays in the table with a remark, and the corrected figure stands beside it."],
];
