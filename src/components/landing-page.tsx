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
  ["FAQ", "#faq"],
  ["Download", "#download"],
]

function Brand() {
  return <a href="#top" className="inline-flex items-center gap-2.5 text-[1.75rem] font-bold tracking-[-.05em]">
    <FocalMark className="size-[1.22em] text-primary" />Focal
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
    <div className="mx-auto flex max-w-7xl items-center justify-between px-[5%] xl:px-10">
      <Brand />
      <div className="flex items-center gap-2 sm:gap-5">
        <button className="grid size-10 place-items-center rounded-full hover:bg-foreground/8" aria-label={night ? "Switch to day" : "Switch to night"} onClick={() => setTheme(night ? "light" : "dark")}>
          {night ? <Sun size={20} /> : <Moon size={20} />}
        </button>
        <a className="site-button small bg-foreground text-background" href="/app">Open app <ArrowUpRight size={17} /></a>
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
    copy: "Bring your class cycle, SACs and VCAA exams into one calendar. Auto-plan fits the next fortnight of revision into your free periods and study days.",
    views: [["today", "Today"], ["calendar", "Calendar"], ["timetable", "Timetable"]],
  },
  {
    icon: "timer",
    title: "Make time to focus",
    copy: "Start a planned session in one click. Use a stopwatch or Pomodoro blocks, set break reminders and watch your daily goal fill up as you study.",
    views: [["focus", "Study timer"]],
  },
  {
    icon: "paper",
    title: "Practise under pressure",
    copy: "Find past VCAA papers and examiner reports. Run timed exams and SACs, enter marks question by question or paste a whole spreadsheet of results.",
    views: [["library", "Paper library"], ["exams", "Practice"], ["sacs", "Assessments"]],
  },
  {
    icon: "cards",
    title: "Learn from lost marks",
    copy: "Turn missed questions into revision cards. Rate your recall to space out reviews, export a practice PDF and flag the skills that need more work.",
    views: [["mistakes", "Mistakes"], ["stoplight", "Skills"], ["subjects", "Subjects"]],
  },
  {
    icon: "results",
    title: "See where you stand",
    copy: "Set goals and compare marks with VCAA grade distributions. Follow raw and scaled study score estimates and see how different results could change your ATAR.",
    views: [["vcaa", "Benchmarks"], ["predictor", "Study score"], ["atar", "ATAR"]],
  },
  {
    icon: "friends",
    title: "Study together",
    copy: "See who’s studying, join friends for a session and compare weekly study time. Review your own streaks, subject mix and results to plan next week.",
    views: [["friends", "Friends"], ["progress", "Progress"]],
  },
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
        <h1>Your VCE, <em>in focus.</em></h1>
        <p className="mx-auto mt-5 max-w-[29em] text-balance">Plan your week, practise past papers and turn mistakes into revision. One study space built for VCE.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="/app" className="site-button primary">Start studying <ArrowRight size={19} /></a>
          <a href="#download" className="site-button secondary"><Download size={18} /> Download</a>
        </div>
      </section>
      <StudyPreview entry={entry} />
      <section id="features" className="site-section">
        <h2 className="text-center">From first class to <em>final exam.</em></h2>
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
                {views.map(([view, label]) => <a className="site-link" key={view} href={routePath({ view })}>{label}<ArrowUpRight size={14} /></a>)}
              </div>
            </article>
          ))}
        </div>
      </section>
      <section id="faq" className="site-section grid items-start gap-8 border-t md:grid-cols-[2fr_3fr]">
        <h2>Questions<em>?</em></h2>
        <div>
          {questions.map(([question, answer]) => <details className="group border-b" key={question}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-lg font-semibold">{question}<ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180" /></summary>
            <p className="pb-6 leading-relaxed text-muted-foreground">{answer}</p>
          </details>)}
        </div>
      </section>
      <section id="download" className="site-download px-5 text-center">
        <h2>Take Focal <em>with you.</em></h2>
        <p className="mt-4 text-lg text-balance">Study in your browser or download Focal for macOS, Windows and Linux.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a href="/app" className="site-button primary">Open app <ArrowUpRight size={18} /></a>
          <a href="https://github.com/flandyw/focal/releases/latest" className="site-button secondary"><Download size={18} /> Desktop installers</a>
        </div>
      </section>
    </main>
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8">
      <Brand />
      <div className="flex gap-5">
        <a className="site-link" href="https://github.com/flandyw/focal/tree/main/docs">Docs <ArrowUpRight size={14} /></a>
        <a className="site-link" href="https://github.com/flandyw/focal">GitHub <ArrowUpRight size={14} /></a>
      </div>
    </footer>
  </div>
}
