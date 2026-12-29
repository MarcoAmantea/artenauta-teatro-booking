// The four windows follow the printed cuts in the official 934 × 1320 artwork.
// Keep them tied to this edition, independent of the poster uploaded for zooming.
export const seasonArtwork = '/scena/essere-umano-xi.webp';

const bands = [
  'M327 555 Q338 438 476 366 Q598 306 723 374 Q870 449 876 589 Z',
  'M328 556 L877 590 L912 674 L908 747 L302 798 L302 616 Z',
  'M322 797 L875 751 L879 877 L824 967 L361 949 Z',
  'M378 951 L816 969 Q758 1135 601 1139 Q442 1132 378 951Z',
];

export default function SeasonPortrait({ onOpen, disabled }) {
  return (
    <button type="button" className="ar-portrait" aria-label="Apri la locandina di L’essere e l’umano"
      aria-haspopup="dialog" aria-controls="ar-poster-preview" disabled={disabled} onClick={onOpen}>
      <span className="ar-portrait-sun" />
      <svg viewBox="245 316 718 848" focusable="false" aria-hidden="true">
        <defs>
          <image id="ar-season-art" href={seasonArtwork} width="934" height="1320" />
          {bands.map((d, index) => (
            <clipPath id={'ar-cut-' + index} key={index}><path d={d} /></clipPath>
          ))}
        </defs>
        {bands.map((_, index) => (
          <g className="ar-portrait-band" key={index} style={{'--band':index}}>
            <use href="#ar-season-art" clipPath={'url(#ar-cut-' + index + ')'} />
          </g>
        ))}
      </svg>
    </button>
  );
}
