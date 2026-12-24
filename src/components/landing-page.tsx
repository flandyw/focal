import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { ArrowRight, ArrowUpRight, ChevronDown, Download, Menu, Moon, Sun, X } from "lucide-react"
import { routePath, type AppRoute } from "../lib/routes"
import { FocalMark } from "./focal-mark"
import { StudyPreview } from "./study-preview"
import { studyTools } from "./study-tools"
import "./landing-page.css"

const links = [
  ["Preview", "#preview"],
  ["Features", "#features"],
  ["Results", "#results"],
  ["FAQ", "#faq"],
  ["Download", "#download"],
]

function Brand() {
  return <a href="#top" className="inline-flex items-center gap-2 text-[1.75rem] font-semibold tracking-tight">
    <FocalMark className="size-7 text-primary md:size-8" />Focal
  </a>
}

function SiteHeader() {
  const { resolvedTheme, setTheme } = useTheme()
  const night = resolvedTheme === "dark"
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting))
    observer.observe(document.getElementById("top")!)
    return () => observer.disconnect()
  }, [])

  return <header className="site-header" data-solid={open || scrolled} onKeyDown={event => {
    if (event.key === "Escape" && open) {
      setOpen(false)
      document.getElementById("menu-button")?.focus()
    }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <div className="site-width flex items-center justify-between">
      <Brand />
      <div className="order-last flex items-center gap-2 sm:gap-4">
        <button className="grid size-10 place-items-center rounded-lg hover:bg-foreground/8" aria-label={night ? "Switch to day" : "Switch to night"} onClick={() => setTheme(night ? "light" : "dark")}>
          {night ? <Sun /> : <Moon />}
        </button>
        <a className="site-button small bg-foreground text-background" href="/app">Open app <ArrowRight /></a>
        <button id="menu-button" aria-expanded={open} aria-controls="site-nav" aria-label={open ? "Close navigation" : "Open navigation"}
          className="grid size-10 place-items-center md:hidden" onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
      </div>
      <nav id="site-nav" aria-label="Website" className={open ? "flex" : "hidden md:flex"}>
        {links.map(([label, href]) => <a key={href} href={href} onClick={() => setOpen(false)}>{label}</a>)}
      </nav>
    </div>
  </header>
}

const features: { icon: keyof typeof studyTools; title: string; copy: string; views: [AppRoute["view"], string][] }[] = [
  {
    icon: "calendar",
    title: "Plan around school",
    copy: "See classes, SACs and VCAA exams in one calendar. Auto-plan fits two weeks of revision into your free periods and study days.",
    views: [["today", "Today"], ["calendar", "Calendar"], ["timetable", "Timetable"]],
  },
  {
    icon: "timer",
    title: "Time a study session",
    copy: "Start a stopwatch or a Pomodoro block straight from your plan. Set break reminders and track time towards your daily goal.",
    views: [["focus", "Study timer"]],
  },
  {
    icon: "paper",
    title: "Sit a practice exam",
    copy: "Find VCAA papers and examiner reports. Time an exam or SAC, then mark each question or paste results from a spreadsheet.",
    views: [["library", "Paper library"], ["exams", "Practice"], ["sacs", "Assessments"]],
  },
  {
    icon: "cards",
    title: "Learn from lost marks",
    copy: "Turn missed questions into revision cards. Rate your recall to schedule reviews, flag skills to revisit or print a practice PDF.",
    views: [["mistakes", "Mistakes"], ["stoplight", "Skills"], ["subjects", "Subjects"]],
  },
  {
    icon: "results",
    title: "Estimate your ATAR",
    copy: "Set goals and compare marks with VCAA grade distributions. Try different raw and scaled study scores to see how your ATAR could change.",
    views: [["vcaa", "Benchmarks"], ["predictor", "Study score"], ["atar", "ATAR"]],
  },
  {
    icon: "friends",
    title: "Study together",
    copy: "Join a friend’s study session and compare weekly hours. Check your streak, results and time spent on each subject as you plan next week.",
    views: [["friends", "Friends"], ["progress", "Progress"]],
  },
]

const results = [
  { subject: "Physical Education", score: 49 },
  { subject: "Physical Education", score: 46 },
  { subject: "General Mathematics", score: 43 },
  { subject: "Mathematical Methods", score: 42 },
]

const questions = [
  ["Do I need an account?", "You can start studying straight away. Focal saves your work on this device. Sign in to sync across devices, share study sessions with Folio and study alongside friends."],
  ["Can I use Focal offline?", "Yes. Open the web app and the tools you need while connected, or install the desktop app. You can keep studying offline. If you’re signed in, Focal syncs pending changes when you reconnect."],
  ["How does Focal track my subjects?", "Add your VCE subjects and score goals, then rate each skill red, amber or green. Focal prioritises weaker topics in your study plan. When you finish a subject, record your final result and keep its history by year."],
  ["Are the score predictions official?", "They’re estimates for planning. Focal uses your results and historical VCAA and VTAC data. Your actual study scores, scaling and ATAR depend on your final performance and your cohort."],
  ["Can I get personalised revision suggestions?", "Auto-plan uses your skill ratings and upcoming assessments. Practice can also build a prompt for a chatbot to generate a tailored paper. For optional AI summaries and suggested next steps, sign in and connect your Gateway key in Settings."],
  ["Can I use Focal on my phone?", "Open the web app in your mobile browser. On iPhone, choose Share, then Add to Home Screen in Safari. On Android, choose Install app or Add to Home screen from the browser menu. You can turn on reminders in Settings."],
  ["What can I customise?", "Change the colour theme, fonts and spacing, arrange your sidebar or phone tabs, and choose which reminders you receive. Settings also lets you export a backup, restore a previous version or recover deleted items."],
]

export default function LandingPage({ entry }: { entry: string }) {
  useEffect(() => {
    document.title = "Focal — Your VCE study space"
    // The browser may have tried to find the anchor before React mounted.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" })
  }, [])
  return <div className="landing">
    <div id="top" className="absolute top-0 h-12" />
    <SiteHeader />
    <main>
      <section className="hero text-center">
        <h1>Your VCE, <span>in focus</span></h1>
        <p className="mx-auto mt-5 max-w-[26em] text-balance">Plan around your SACs, sit past VCAA papers and turn missed questions into revision cards</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="/app" className="site-button primary">Start studying <ArrowRight /></a>
          <a href="#download" className="site-button secondary"><Download /> Download</a>
        </div>
        <nav aria-label="Try one tool" className="mx-auto mt-5 flex w-fit flex-wrap justify-center gap-x-5 gap-y-1 rounded-xl bg-background/95 px-4 py-1 text-sm font-medium">
          <a className="site-link min-h-10" href={routePath({ view: "focus" })}>Study timer</a>
          <a className="site-link min-h-10" href={routePath({ view: "library" })}>Find a paper</a>
          <a className="site-link min-h-10" href={routePath({ view: "atar" })}>Estimate ATAR</a>
        </nav>
      </section>
      <StudyPreview entry={entry} />
      <section id="features" className="site-width site-section">
        <h2>From first class to final exam</h2>
        <div className="mt-12 grid gap-x-12 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 lg:gap-y-16">
          {features.map(({ icon, title, copy, views }) => (
            <article key={title} className="flex flex-col items-start">
              <svg className="tool-art" viewBox="0 0 88 88" fill="none" stroke="currentColor"
                strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {studyTools[icon]}
              </svg>
              <h3 className="mb-2 text-2xl font-semibold tracking-tight">{title}</h3>
              <p className="flex-1 leading-relaxed text-muted-foreground">{copy}</p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                {views.map(([view, label]) => <a className="site-link" key={view} href={routePath({ view })}>{label}</a>)}
              </div>
            </article>
          ))}
        </div>
      </section>
      <section id="results" className="site-width site-section border-t text-center">
        <h2>VCE results</h2>
        <p className="mt-4 text-lg text-balance text-muted-foreground">Focal helped students achieve these raw study scores out of 50.</p>
        <dl className="mt-10 grid grid-cols-2 gap-y-10 md:grid-cols-4">
          {results.map(({ subject, score }) => (
            <div key={subject + score} className="flex flex-col-reverse justify-end gap-2 px-2 even:border-l md:not-first:border-l">
              <dt className="font-medium text-balance lg:text-lg">{subject}</dt>
              <dd className="text-primary">{score}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section id="faq" className="site-width site-section grid items-start gap-8 border-t md:grid-cols-[1fr_2fr]">
        <h2>FAQ</h2>
        <div>
          {questions.map(([question, answer]) => <details className="group border-b" key={question}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-lg font-medium hover:text-primary">{question}<ChevronDown className="shrink-0 group-open:rotate-180" /></summary>
            <p className="pb-6 leading-relaxed text-muted-foreground">{answer}</p>
          </details>)}
        </div>
      </section>
      <section id="download" className="site-download px-5 text-center">
        <h2>Get Focal</h2>
        <p className="mt-4 text-lg text-balance">Open Focal in your browser or download it for macOS, Windows or Linux</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a href="/app" className="site-button primary">Open app <ArrowRight /></a>
          <a href="https://github.com/flandyw/focal/releases/latest" className="site-button secondary"><Download /> Desktop installers</a>
        </div>
      </section>
    </main>
    <footer className="site-width flex flex-wrap items-center justify-between gap-4 py-8">
      <Brand />
      <div className="flex flex-wrap gap-5">
        <a className="site-link" href="/legal/privacy.html">Privacy</a>
        <a className="site-link" href="/legal/terms.html">Terms</a>
        <a className="site-link" href="https://github.com/flandyw/focal/tree/main/docs">Docs <ArrowUpRight /></a>
        <a className="site-link" href="https://github.com/flandyw/focal">GitHub <ArrowUpRight /></a>
      </div>
      <p className="w-full text-sm text-muted-foreground">VCE® is a registered trademark of the VCAA. Focal is independent and is not affiliated with or endorsed by the VCAA.</p>
    </footer>
  </div>
}
