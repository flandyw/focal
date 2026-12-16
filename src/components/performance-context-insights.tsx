import { useMemo } from "react"
import { Badge } from "./ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import type { ExamAttempt } from "../lib/exam-data"
import { buildPerformanceContextAnalysis } from "../lib/performance-context"
import type { SacRecord } from "../lib/sac"

type PerformanceContextInsightsProps = {
  attempts: ExamAttempt[]
  sacRecords: SacRecord[]
}

export function PerformanceContextInsights({ attempts, sacRecords }: PerformanceContextInsightsProps) {
  const analysis = useMemo(() => buildPerformanceContextAnalysis(attempts, sacRecords), [attempts, sacRecords])
  const strongestPositive = analysis.insights.find((insight) => insight.favourableChange > 0)

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <CardTitle>Conditions and headspace</CardTitle>
            <CardDescription>See how sleep and how you felt relate to your marks, compared with your usual results for the same subject and assessment type.</CardDescription>
          </div>
          <Badge variant="secondary">{analysis.recordedAssessments} of {analysis.completedAssessments} results with check-ins</Badge>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {analysis.insights.length ? (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              {analysis.insights.slice(0, 3).map((insight) => (
                <div key={insight.key} className="rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground">{insight.label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {insight.favourableChange > 0 ? "+" : ""}{insight.favourableChange.toFixed(1)} pts
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">with {insight.condition} · {insight.sampleSize} results</p>
                </div>
              ))}
            </div>
            <div className="rounded-lg bg-muted/50 px-4 py-3 text-sm">
              {strongestPositive
                ? <><span className="font-medium">Something to try:</span> {strongestPositive.action}</>
                : <>No higher-mark pattern yet. Keep adding check-ins to your results.</>}
            </div>
            <p className="text-xs text-muted-foreground">These patterns don’t show what caused your marks to change.</p>
          </>
        ) : (
          <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-4 text-sm">
            <p className="font-medium">Not enough check-ins yet</p>
            <p className="text-muted-foreground">When logging an exam or SAC result, fill in the same field (such as sleep or focus) for at least three results. The values can’t all be the same.</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
