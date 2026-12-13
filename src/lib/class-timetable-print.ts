import { periodSubjectName } from "./class-timetable"
import { examHost } from "./host"
import type { TimetablePeriod } from "./types"

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

export async function printClassTimetable(days: TimetablePeriod[][]) {
  const columns = days.map((periods, index) => `<section>
    <h2>Day ${index + 1}</h2>
    ${periods.length ? `<ul>${periods.map((period) => {
      const name = periodSubjectName(period) || period.period
      const details = [period.period === name ? "" : period.period, period.location].filter(Boolean).join(" · ")
      return `<li>
        <strong>${escapeHtml(name)}</strong>
        <span class="time">${escapeHtml(period.startTime)}–${escapeHtml(period.endTime)}</span>
        ${details ? `<small>${escapeHtml(details)}</small>` : ""}
      </li>`
    }).join("")}</ul>` : "<p>No periods</p>"}
  </section>`)
  const groups = Array.from({ length: Math.ceil(columns.length / 5) }, (_, index) =>
    `<div class="days">${columns.slice(index * 5, index * 5 + 5).join("")}</div>`).join("")
  const html = `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Class timetable · Focal</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 24px auto; padding: 0 16px; max-width: 1080px; font: 14px/1.35 system-ui, sans-serif; color: #171717; }
  header { margin-bottom: 16px; break-after: avoid; }
  h1 { margin: 0; font-size: 24px; }
  header p { margin: 2px 0 0; }
  .days { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; break-inside: avoid; }
  section { border: 1px solid #777; border-radius: 4px; overflow-wrap: anywhere; }
  section p, h2, li { margin: 0; padding: 5px 7px; }
  h2 { font-size: 14px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; border-top: 1px solid #bbb; break-inside: avoid; }
  .time { order: -1; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  small { font-size: 11px; }
  @media screen and (max-width: 680px) { .days { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media print {
    body { margin: 0; padding: 0; max-width: none; font-size: 12px; line-height: 1.15; }
    header, .days { margin-bottom: 8px; }
    section p, h2, li { padding-block: 2px; }
    li { display: block; padding-inline: 5px; }
    li:has(small) strong { display: block; }
    .time { font-size: 11px; }
  }
</style>
</head>
<body>
<header><h1>Class timetable</h1><p>${days.length}-day cycle</p></header>
<main>${groups}</main>
</body>
</html>`

  if (examHost.report) return examHost.report(html, "focal-timetable.html")
  const preview = window.open("", "_blank", "width=1120,height=780")
  if (!preview) throw new Error("Allow pop-ups to print the timetable.")
  preview.opener = null
  preview.document.write(html)
  preview.document.close()
  preview.focus()
  preview.print()
}
