/**
 * Prompt text that teaches the PDF and PPT agents when and how to add a chart.
 * The honesty rule matters most: a chart of invented numbers looks authoritative
 * and is worse than no chart.
 */
const CHART_SHAPE =
  '"chart": {"type": "bar", "title": "What is measured", "labels": ["2021", "2022", "2023"], "series": [{"name": "Series name", "values": [12, 18, 25]}], "unit": "%", "caption": "Source: where the data comes from"}';

const COMMON_RULES = `- Add a chart ONLY when numbers genuinely help AND you have the real data: from the user's request, attached files or the background research. Never invent, estimate or "illustrate" figures. If there is no real data, add no chart.
- "type": "bar" compares categories, "line" shows change over time, "pie" or "doughnut" shows parts of a whole (one series, non-negative values).
- "values" are plain JSON numbers (no strings, no units inside). "labels" and every series "values" list have the same length.
- 2 to 12 labels (2 to 8 for pie and doughnut), at most 4 series, series names under 30 characters.
- "title" says what is measured and in which unit; "unit" is optional ("%", "$", "runs", "M"). Use "Rs." or "INR" for rupees, never a special symbol.
- "caption" names the source when you know it (for example "Source: ESPNcricinfo"). Leave it out if you do not.`;

export const PDF_CHART_GUIDE = `# Charts (optional)

A section may include one chart, next to its text:
${CHART_SHAPE}
${COMMON_RULES}
- At most one chart per section and three per document. The section text should explain what the chart shows.`;

export const PPT_CHART_GUIDE = `# Charts (optional)

A slide may include one chart:
${CHART_SHAPE}
${COMMON_RULES}
- A slide with a chart still needs 2 or 3 short "points" that state what the chart shows (takeaways, not data dumps).
- At most one chart per slide and about one slide in three should have a chart.`;
