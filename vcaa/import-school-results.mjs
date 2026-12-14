// Builds public/vcaa-school-results.json from VCAA's Senior Secondary Completion
// and Achievement Information (per-school median study score, % of scores 40+)
// and ACARA's School Profile (ICSEA, used only as a prior; it is not written out).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SSCAI_PAGE = "https://www.vcaa.vic.edu.au/administration/school-administration/performance-senior-secondary/senior-secondary-completion-and-achievement-information";
const ACARA_PAGE = "https://acara.edu.au/contact-us/acara-data-access";
const OUT = "public/vcaa-school-results.json";
const YEARS = 4;
const STATE_MEDIAN = 30;
const STATE_SD = 7;
// Pseudo-students pulling a school's spread towards the state's.
const SPREAD_PRIOR_STUDENTS = 150;
// VCAA truncates school names to about 32 characters with its own abbreviations.
const ABBREVIATIONS = { sec: "secondary", schl: "school", coll: "college", comm: "community", internatl: "international", gs: "grammar school", sth: "south", nth: "north", orth: "orthodox", uni: "university", tech: "technology", saint: "st", sc: "secondary college" };

const tmp = mkdtempSync(join(tmpdir(), "focal-schools-"));
try {
    await main();
} finally {
    rmSync(tmp, { recursive: true, force: true });
}

async function main() {
    const sscaiLinks = links(await text(SSCAI_PAGE), SSCAI_PAGE).filter((url) => /\.xlsx$/i.test(url) && /(senior.?secondary|sscai)/i.test(url));
    const sources = sscaiLinks
        .map((url) => ({ url, year: Number(decodeURIComponent(url).match(/\/(20\d\d)[_-]?[A-Z]/)?.[1] ?? decodeURIComponent(url).match(/(20\d\d)/g)?.at(-1)) }))
        .filter((source) => source.year > 2000)
        .sort((a, b) => b.year - a.year)
        .filter((source, index, all) => all.findIndex((other) => other.year === source.year) === index)
        .slice(0, YEARS);
    if (sources.length === 0) throw new Error(`No SSCAI spreadsheets linked from ${SSCAI_PAGE}`);

    const profileUrl = links(await text(ACARA_PAGE), ACARA_PAGE)
        .filter((url) => /School%20Profile%20\d{4}\.xlsx$/i.test(url))
        .sort()
        .at(-1);
    if (!profileUrl) throw new Error(`No ACARA School Profile spreadsheet linked from ${ACARA_PAGE}`);

    const schools = new Map();
    for (const source of sources) {
        const rows = await sheetRows(source.url);
        const headerIndex = rows.findIndex((row) => row[0] === "School");
        if (headerIndex < 0) throw new Error(`${source.url}: no header row`);
        const header = rows[headerIndex];
        const column = (pattern) => {
            const index = header.findIndex((cell) => pattern.test(cell));
            if (index < 0) throw new Error(`${source.url}: no column ${pattern}`);
            return index;
        };
        const nameCol = column(/^School$/);
        const localityCol = column(/^Locality$/);
        const studentsCol = column(/^Number of students enrolled in at least one VCE/);
        const medianCol = column(/^Median VCE study score/);
        const pct40Col = column(/^Percentage of study scores of 40 and over/);
        for (const row of rows.slice(headerIndex + 1)) {
            const name = row[nameCol]?.trim();
            if (!name) continue;
            const locality = titleCase(row[localityCol]?.trim() ?? "");
            const key = `${normalise(name)}|${normalise(locality)}`;
            const school = schools.get(key) ?? { name, locality, history: [] };
            school.history.push({
                year: source.year,
                students: number(row[studentsCol]),
                median: number(row[medianCol]),
                pct40: number(row[pct40Col]),
            });
            schools.set(key, school);
        }
    }

    const icseaByKey = new Map();
    const icseaByName = new Map();
    const [profileHeader, ...profileRows] = await sheetRows(profileUrl, /School ?Profile/);
    const [nameAt, suburbAt, stateAt, icseaAt] = ["School Name", "Suburb", "State", "ICSEA"].map((label) => profileHeader.indexOf(label));
    if (Math.min(nameAt, suburbAt, stateAt, icseaAt) < 0) throw new Error(`${profileUrl}: missing School Name, Suburb, State or ICSEA column`);
    for (const row of profileRows) {
        const icsea = number(row[icseaAt]);
        if (row[stateAt] !== "VIC" || icsea === null) continue;
        icseaByKey.set(`${normalise(row[nameAt])}|${normalise(row[suburbAt])}`, icsea);
        // A name shared by two campuses is ambiguous without the suburb.
        icseaByName.set(normalise(row[nameAt]), icseaByName.has(normalise(row[nameAt])) ? null : icsea);
    }

    const entries = [...schools.values()].map((school) => {
        const key = `${normalise(school.name)}|${normalise(school.locality)}`;
        const icsea = icseaByKey.get(key) ?? icseaByName.get(normalise(school.name)) ?? null;
        const reported = school.history.filter((year) => year.median !== null && year.students !== null && year.students > 0);
        return { ...school, icsea, reported };
    });

    // Year-to-year noise of a school's median scales like 1/students: noise = c / students.
    let noiseSum = 0;
    let noiseDf = 0;
    for (const school of entries) {
        if (school.reported.length < 2) continue;
        const mean = weightedMean(school.reported.map((year) => [year.median, year.students]));
        noiseSum += school.reported.reduce((total, year) => total + year.students * (year.median - mean) ** 2, 0);
        noiseDf += school.reported.length - 1;
    }
    const noise = noiseSum / noiseDf;

    // ICSEA prior: weighted least squares of each school's mean median on ICSEA.
    const fitted = entries.filter((school) => school.icsea !== null && school.reported.length > 0).map((school) => {
        const students = school.reported.reduce((total, year) => total + year.students, 0);
        return { x: school.icsea, y: weightedMean(school.reported.map((year) => [year.median, year.students])), w: students, sampling: noise / students };
    });
    const totalW = fitted.reduce((total, point) => total + point.w, 0);
    const meanX = fitted.reduce((total, point) => total + point.w * point.x, 0) / totalW;
    const meanY = fitted.reduce((total, point) => total + point.w * point.y, 0) / totalW;
    const slope = fitted.reduce((total, point) => total + point.w * (point.x - meanX) * (point.y - meanY), 0) /
        fitted.reduce((total, point) => total + point.w * (point.x - meanX) ** 2, 0);
    const intercept = meanY - slope * meanX;
    // Method of moments: residual variance between schools minus the part explained by sampling noise.
    const residualVariance = fitted.reduce((total, point) => total + (point.y - intercept - slope * point.x) ** 2, 0) / (fitted.length - 2);
    const meanSampling = fitted.reduce((total, point) => total + point.sampling, 0) / fitted.length;
    const priorVariance = Math.max(1, residualVariance - meanSampling);
    // Schools with no ICSEA shrink towards the state median with the full between-school variance.
    const allMeans = entries.filter((school) => school.reported.length > 0).map((school) => weightedMean(school.reported.map((year) => [year.median, year.students])));
    const statePriorVariance = Math.max(priorVariance, variance(allMeans) - meanSampling);

    const output = entries.flatMap((school) => {
        const priorMedian = school.icsea === null ? STATE_MEDIAN : intercept + slope * school.icsea;
        const priorVar = school.icsea === null ? statePriorVariance : priorVariance;
        if (school.reported.length === 0 && school.icsea === null) return [];
        // Normal-normal posterior: each year's median is an observation with variance noise / students.
        const precision = 1 / priorVar + school.reported.reduce((total, year) => total + year.students / noise, 0);
        const median = (priorMedian / priorVar + school.reported.reduce((total, year) => total + year.median * year.students / noise, 0)) / precision;

        // Spread from median and share of 40+ scores, assuming normal study scores (40+ means above 39.5).
        const spreads = school.reported.flatMap((year) => {
            if (year.pct40 === null || year.pct40 <= 0 || year.pct40 >= 100) return [];
            const sd = (39.5 - year.median) / inverseNormal(1 - year.pct40 / 100);
            return Number.isFinite(sd) && sd > 0 ? [[clamp(sd, 3, 12), year.students]] : [];
        });
        const spreadStudents = spreads.reduce((total, [, students]) => total + students, 0);
        const spread = (STATE_SD * SPREAD_PRIOR_STUDENTS + spreads.reduce((total, [sd, students]) => total + sd * students, 0)) / (SPREAD_PRIOR_STUDENTS + spreadStudents);

        return [{
            name: school.name,
            locality: school.locality,
            median: round(median),
            spread: round(spread),
            uncertainty: round(Math.sqrt(1 / precision)),
            estimated: school.reported.length === 0,
            history: school.history
                .sort((a, b) => b.year - a.year)
                .map(({ year, students, median: yearMedian, pct40 }) => ({ year, students, median: yearMedian, pct40 })),
        }];
    }).sort((a, b) => a.name.localeCompare(b.name) || a.locality.localeCompare(b.locality));

    const matched = entries.filter((school) => school.icsea !== null).length;
    writeFileSync(OUT, `${JSON.stringify({
        generatedAt: new Date().toISOString(),
        sources: [...sources.map((source) => source.url), profileUrl],
        model: {
            icseaIntercept: round(intercept, 4),
            icseaSlope: round(slope, 6),
            betweenSchoolSd: round(Math.sqrt(priorVariance)),
            yearNoisePerStudent: round(noise),
        },
        schools: output,
    })}\n`);
    console.log(`Wrote ${output.length} schools (${sources.map((source) => source.year).join(", ")}), ICSEA matched ${matched}/${entries.length}, ` +
        `prior median = ${intercept.toFixed(1)} + ${slope.toFixed(4)}·ICSEA, between-school sd ${Math.sqrt(priorVariance).toFixed(2)}, noise ${noise.toFixed(1)}/students`);
}

async function text(url) {
    const response = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Focal data import)" } });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    return response.text();
}

function links(html, base) {
    return [...html.matchAll(/href="([^"]+)"/g)].map((match) => new URL(match[1].replaceAll("&amp;", "&"), base).href);
}

// Reads the first worksheet (or the one whose name matches) with the system `unzip`, avoiding a spreadsheet dependency.
async function sheetRows(url, sheetName) {
    const response = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Focal data import)" } });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const file = join(tmp, `${Math.random().toString(36).slice(2)}.xlsx`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    const read = (path) => execFileSync("unzip", ["-p", file, path], { maxBuffer: 1 << 28 }).toString("utf8");
    const entries = execFileSync("unzip", ["-Z1", file]).toString("utf8").split("\n");
    const strings = entries.includes("xl/sharedStrings.xml")
        ? [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) =>
            decode([...match[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((part) => part[1]).join("")))
        : [];
    let sheetPath = "xl/worksheets/sheet1.xml";
    if (sheetName) {
        const sheets = [...read("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)];
        const relations = read("xl/_rels/workbook.xml.rels");
        const id = sheets.find(([, name]) => sheetName.test(decode(name)))?.[2];
        const target = id && relations.match(new RegExp(`Id="${id}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${id}"`));
        if (!target) throw new Error(`${url}: no sheet ${sheetName}`);
        sheetPath = `xl/${(target[1] ?? target[2]).replace(/^\/?xl\//, "")}`;
    }
    return [...read(sheetPath).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
        const cells = [];
        for (const cell of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const value = cell[3]?.match(/<v>([^<]*)<\/v>/)?.[1] ?? cell[3]?.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
            cells[columnIndex(cell[1])] = value === undefined ? "" : /t="s"/.test(cell[2]) ? strings[Number(value)] : decode(value);
        }
        return Array.from(cells, (value) => value ?? "");
    });
}

function columnIndex(letters) {
    return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function decode(value) {
    return value.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
}

function number(value) {
    const parsed = Number(String(value ?? "").trim());
    return String(value ?? "").trim() !== "" && Number.isFinite(parsed) ? parsed : null;
}

function normalise(value) {
    return String(value ?? "").toLowerCase().replaceAll("&", " and ").replace(/[^a-z0-9]+/g, " ").trim()
        .split(" ").map((word) => ABBREVIATIONS[word] ?? word).join(" ");
}

function titleCase(value) {
    return value.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function weightedMean(pairs) {
    const weight = pairs.reduce((total, [, w]) => total + w, 0);
    return pairs.reduce((total, [value, w]) => total + value * w, 0) / weight;
}

function variance(values) {
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    return values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1);
}

function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}

function round(value, places = 1) {
    return Number(value.toFixed(places));
}

// Acklam's inverse-normal approximation (same as src/lib/study-score.ts).
function inverseNormal(probability) {
    const p = clamp(probability, 0.001, 0.999);
    const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
    const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
    const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
    const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
    if (p < 0.02425) {
        const q = Math.sqrt(-2 * Math.log(p));
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p > 1 - 0.02425) {
        const q = Math.sqrt(-2 * Math.log(1 - p));
        return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    const q = p - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
