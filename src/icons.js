// Small line icons for each instrument (drawn for Doodle Orchestra).
// They use currentColor, so each one takes its instrument's colour.
const svg = body => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const INSTRUMENT_ICONS = {
  // a side-blown flute: long tube, mouth hole and finger holes
  flute: svg(`<path d="M3.2 17.8 17.8 3.2a1.6 1.6 0 0 1 2.3 2.3L5.5 20.1a1.6 1.6 0 0 1-2.3-2.3Z"/>
    <circle cx="16.4" cy="6.9" r=".9" fill="currentColor" stroke="none"/>
    <circle cx="12.2" cy="11.1" r=".75" fill="currentColor" stroke="none"/>
    <circle cx="10" cy="13.3" r=".75" fill="currentColor" stroke="none"/>
    <circle cx="7.8" cy="15.5" r=".75" fill="currentColor" stroke="none"/>`),
  // an acoustic guitar: rounded body, sound hole, neck and head
  guitar: svg(`<path d="M11.2 9.6c-1.6-1.6-4-1.2-4.9.4-.6 1-.3 2-1.1 2.8-.9.8-2.4.9-2.6 2.9-.3 2.8 2.4 5.5 5.2 5.2 2-.2 2.1-1.7 2.9-2.6.8-.8 1.8-.5 2.8-1.1 1.6-.9 2-3.3.4-4.9Z"/>
    <circle cx="8.3" cy="15.7" r="1.4"/>
    <path d="m12.2 11.8 7.3-7.3"/><path d="m18.3 3.3 2.4 2.4"/>`),
  // a keyboard: white keys with three black keys
  piano: svg(`<rect x="2.5" y="5" width="19" height="14" rx="2"/>
    <path d="M7.25 12.5V19M12 12.5V19M16.75 12.5V19"/>
    <rect x="5.9" y="5" width="2.7" height="7.5" rx=".6" fill="currentColor" stroke="none"/>
    <rect x="10.65" y="5" width="2.7" height="7.5" rx=".6" fill="currentColor" stroke="none"/>
    <rect x="15.4" y="5" width="2.7" height="7.5" rx=".6" fill="currentColor" stroke="none"/>`),
  // a violin-family body with f-holes, plus a bow across it
  strings: svg(`<path d="M10 7.5c-1.9 0-2.9 1.2-2.9 2.6 0 1 .7 1.6.7 2.3s-1.6 1.3-1.6 3.6c0 2.4 1.9 3.8 3.8 3.8s3.8-1.4 3.8-3.8c0-2.3-1.6-2.9-1.6-3.6s.7-1.3.7-2.3c0-1.4-1-2.6-2.9-2.6Z"/>
    <path d="M10 7.5V2.5M8.4 14v1.6M11.6 14v1.6"/>
    <path d="M14.5 21.5 21.5 6.5"/>`),
  // an electric bass: offset body, long neck, four tuning pegs
  bass: svg(`<path d="M9.6 11.3 6 10.4c-1.4-.3-2.6.9-2.3 2.3l.6 2.4-1.2 1.6c-.6.8-.5 1.9.2 2.6l1.4 1.4c.7.7 1.8.8 2.6.2l1.6-1.2 2.4.6c1.4.3 2.6-.9 2.3-2.3l-.9-3.6"/>
    <path d="m8.2 15.8 13-13"/><path d="M7.2 14.2l2.6 2.6"/>
    <path d="m18.7 3.2.9-.9M20.8 5.3l.9-.9M17.2 4.7l-.9-.9M19.3 6.8l-.9-.9"/>`),
};
