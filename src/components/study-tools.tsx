export const studyTools = {
  calendar: <>
    <rect x="11" y="20" width="66" height="57" rx="8" fill="var(--wash)" />
    <rect x="7" y="16" width="66" height="57" rx="8" fill="var(--card)" />
    <path d="M7 32v-8a8 8 0 0 1 8-8h50a8 8 0 0 1 8 8v8Z" fill="var(--blue)" />
    {[21, 40, 59].map(x => <rect key={x} x={x - 3} y="9" width="6" height="15" rx="3" fill="var(--card)" />)}
    <path d="M18 43h5m8 0h5m8 0h5m8 0h5M18 53h5m8 0h5m21 0h5M18 63h5m8 0h5m8 0h5" opacity=".55" />
    <circle cx="47" cy="53" r="8" fill="var(--gold)" />
    <path d="m44 53 2 2 4-5" stroke="var(--ink)" />
  </>,
  timer: <>
    <path d="M39 12h10v12H39zM63 25l7-7 6 6-7 7" fill="var(--wash)" />
    <rect x="35" y="6" width="18" height="8" rx="2" fill="var(--blue)" />
    <circle cx="44" cy="49" r="31" fill="var(--wash)" />
    <circle cx="44" cy="49" r="25" fill="var(--card)" />
    <path d="M44 49V25a24 24 0 0 1 21 12Z" fill="var(--gold)" stroke="none" />
    {Array.from({ length: 12 }, (_, i) =>
      <path key={i} d="M44 28v2" transform={`rotate(${i * 30} 44 49)`} strokeWidth="1.8" />)}
    <path d="m38 53 20-14" strokeWidth="3" />
    <circle cx="44" cy="49" r="3.5" fill="var(--blue)" />
  </>,
  paper: <>
    <g transform="rotate(-8 37 43)">
      <rect x="12" y="12" width="48" height="64" rx="4" fill="var(--wash)" />
      <path d="M21 20h9m-9 7h16" />
    </g>
    <path d="M25 76V14a4 4 0 0 1 4-4h28l14 14v52a4 4 0 0 1-4 4H29a4 4 0 0 1-4-4Z" fill="var(--card)" />
    <path d="M57 10v11q0 3 3 3h11Z" fill="var(--wash)" />
    <path d="M34 23h13" strokeWidth="4" />
    <path d="m33 36 3 3 5-6m-8 15 3 3 5-6" />
    <path d="M47 36h13M47 48h8M34 61h9m-9 7h7" opacity=".55" />
    <g transform="rotate(35 64 55)">
      <path d="M59 33q0-3 3-3h4q3 0 3 3v39l-5 10-5-10Z" fill="var(--gold)" />
      <path d="M59 38h10M59 71h10l-5 11-5-11" fill="var(--card)" />
      <path d="M64 44v20" stroke="var(--ink)" strokeWidth="1.5" />
    </g>
  </>,
  cards: <>
    <g transform="rotate(-14 42 47)">
      <rect x="11" y="15" width="59" height="46" rx="6" fill="var(--blue)" />
      <path d="M19 23h18" stroke="white" />
    </g>
    <rect x="14" y="25" width="60" height="46" rx="6" fill="var(--wash)" />
    <g transform="rotate(9 47 54)">
      <rect x="17" y="33" width="61" height="44" rx="6" fill="var(--card)" />
      <path d="M26 44h13m-13 8h7m-7 15h9" opacity=".6" />
      <path d="M51 60c0-5-6-6-6-12a10 10 0 0 1 20 0c0 6-6 7-6 12Z" fill="var(--gold)" transform="translate(0 3)" />
      <path d="M52 67h6m-4 4h2m-1-8v-8l-3-3m3 3 3-3" />
    </g>
  </>,
  results: <>
    <path d="M9 19h70M9 37h70M9 55h70" strokeDasharray="1 5" opacity=".4" />
    <rect x="13" y="53" width="12" height="20" rx="2" fill="var(--wash)" />
    <rect x="33" y="43" width="12" height="30" rx="2" fill="var(--wash)" />
    <rect x="53" y="32" width="12" height="41" rx="2" fill="var(--blue)" />
    <path d="M7 74h72M11 40l20-15 13 5 26-18" />
    <circle cx="31" cy="25" r="3" fill="var(--card)" />
    <circle cx="44" cy="30" r="3" fill="var(--card)" />
    <path d="M60 11h12l-2 12" />
    <circle cx="67" cy="59" r="14" fill="var(--gold)" />
    <path d="m61 59 4 4 8-9" stroke="var(--ink)" strokeWidth="3" />
  </>,
  friends: <>
    <path d="M6 28c0-8 6-14 14-14h26c8 0 14 6 14 14v13c0 8-6 14-14 14H31L15 66V54c-6-2-9-7-9-13Z" fill="var(--wash)" />
    <circle cx="29" cy="29" r="6" fill="var(--card)" />
    <path d="M18 45a11 9 0 0 1 22 0Z" fill="var(--card)" />
    <path d="M37 49c0-7 5-12 12-12h20c7 0 12 5 12 12v9c0 5-3 9-8 11v10L60 70H49c-7 0-12-5-12-12Z" fill="var(--blue)" />
    <path d="M59 63c-3-3-11-7-11-13 0-6 8-8 11-2 3-6 11-4 11 2 0 6-8 10-11 13Z" fill="var(--gold)" stroke="none" />
  </>,
}
