import { truncate } from './text.js';

/**
 * A readable Markdown copy of a generated PDF or deck. It is stored with the
 * file (the artifact's `source`), because the file itself lives on a CDN and
 * the model cannot read it back. Without it, "make that PDF shorter" or "turn
 * the PDF into slides" has nothing to work from.
 */

const MAX_SOURCE_CHARS = 40_000;

const sectionLines = (sections = [], depth = 2) =>
  (Array.isArray(sections) ? sections : []).flatMap((section) => {
    const heading = section?.heading ?? section?.title;
    const content = section?.content ?? section?.body;
    return [
      heading ? `${'#'.repeat(Math.min(depth, 4))} ${heading}` : '',
      typeof content === 'string' ? content : Array.isArray(content) ? content.join('\n') : '',
      section?.chart?.title ? `(Chart: ${section.chart.title})` : '',
      ...(section?.images ?? []).map((image) =>
        image?.caption ? `(Picture: ${image.caption})` : '(Picture)',
      ),
      ...sectionLines(section?.subsections ?? section?.children, depth + 1),
    ];
  });

export const pdfSource = (data = {}) =>
  truncate(
    data.verbatim && typeof data.content === 'string'
      ? data.content
      : [
          data.title ? `# ${data.title}` : '',
          data.subtitle ?? '',
          data.summary
            ? `Summary: ${Array.isArray(data.summary) ? data.summary.join(' ') : data.summary}`
            : '',
          ...sectionLines(data.sections),
        ]
          .filter(Boolean)
          .join('\n\n'),
    MAX_SOURCE_CHARS,
  );

export const pptSource = (data = {}) =>
  truncate(
    [
      data.title ? `# ${data.title}` : '',
      data.subtitle ?? '',
      ...(Array.isArray(data.slides) ? data.slides : []).map((slide, index) =>
        [
          `## Slide ${index + 1}: ${slide?.title ?? ''}`,
          ...[slide?.points ?? []].flat().map((point) => `- ${point}`),
          slide?.chart?.title ? `(Chart: ${slide.chart.title})` : '',
          ...(slide?.images ?? []).map((image) =>
            image?.caption ? `(Picture: ${image.caption})` : '(Picture)',
          ),
        ]
          .filter(Boolean)
          .join('\n'),
      ),
    ]
      .filter(Boolean)
      .join('\n\n'),
    MAX_SOURCE_CHARS,
  );
