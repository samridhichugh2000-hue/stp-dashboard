import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  newJoiners,
  nrRecords,
  roiRecords,
  qubitScores,
  leads,
  rcbClaims,
  rcbSummary,
  performanceAlerts,
  huddleLogs,
  assessmentChecklists,
  dsrSubmissions,
  stpTaskOverrides,
  meetingLogs,
  emailLogs,
} from "@/lib/schema";

/**
 * External API: returns everything stored for a CSM / new joiner (STP Tracker), by email.
 *
 *   GET /api/external/stp-tracker?email=<email>
 *   Header:  x-api-key: <STP_API_KEY>      (or  Authorization: Bearer <STP_API_KEY>)
 *
 * Bypasses session auth (see proxy.ts matcher) and uses a shared API key instead.
 */

function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.STP_API_KEY;
  if (!expected) return false;
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const provided = req.headers.get("x-api-key") ?? bearer ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function parseJson(value: string | null) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export async function GET(req: NextRequest) {
  if (!process.env.STP_API_KEY) {
    return NextResponse.json({ error: "API not configured" }, { status: 503 });
  }
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const email = new URL(req.url).searchParams.get("email")?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "email query parameter is required" }, { status: 400 });
  }

  const nj = await db
    .select()
    .from(newJoiners)
    .where(sql`lower(${newJoiners.email}) = ${email}`)
    .get();
  if (!nj) {
    return NextResponse.json({ error: "No STP record found for this email" }, { status: 404 });
  }

  const id = nj.id;
  const [
    nr, roi, qubits, leadRows, rcbClaimRows, rcbSummaryRows, alerts,
    huddles, assessments, dsr, taskOverrides, meetings, emails,
  ] = await Promise.all([
    db.select().from(nrRecords).where(eq(nrRecords.njId, id)).all(),
    db.select().from(roiRecords).where(eq(roiRecords.njId, id)).all(),
    db.select().from(qubitScores).where(eq(qubitScores.njId, id)).all(),
    db.select().from(leads).where(eq(leads.njId, id)).all(),
    db.select().from(rcbClaims).where(eq(rcbClaims.njId, id)).all(),
    db.select().from(rcbSummary).where(eq(rcbSummary.njId, id)).all(),
    db.select().from(performanceAlerts).where(eq(performanceAlerts.njId, id)).all(),
    db.select().from(huddleLogs).where(eq(huddleLogs.njId, id)).all(),
    db.select().from(assessmentChecklists).where(eq(assessmentChecklists.njId, id)).all(),
    db.select().from(dsrSubmissions).where(eq(dsrSubmissions.njId, id)).all(),
    db.select().from(stpTaskOverrides).where(eq(stpTaskOverrides.njId, id)).all(),
    db.select().from(meetingLogs).where(eq(meetingLogs.njId, id)).all(),
    db.select().from(emailLogs).where(eq(emailLogs.njId, id)).all(),
  ]);

  return NextResponse.json({
    email: nj.email,
    profile: nj,
    stp: {
      currentPhase: nj.currentPhase,
      extendedDays: nj.stpExtendedDays,
      wip: { marked: nj.stpWipMarked, note: nj.stpWipNote, markedAt: nj.stpWipMarkedAt, markedBy: nj.stpWipMarkedBy },
      closed: { closed: nj.stpClosed, closedAt: nj.stpClosedAt, closedBy: nj.stpClosedBy },
      managerHuddle: { done: nj.managerHuddleDone, doneAt: nj.managerHuddleDoneAt, doneBy: nj.managerHuddleDoneBy },
      metrics: { done: nj.stpMetricsDone, doneAt: nj.stpMetricsDoneAt, doneBy: nj.stpMetricsDoneBy },
      pip: { status: nj.pipStatus, firstSeenAt: nj.pipFirstSeenAt, fromDate: nj.pipFromDate, toDate: nj.pipToDate },
    },
    nrRecords: nr,
    roiRecords: roi,
    qubitScores: qubits,
    leads: leadRows,
    rcbSummary: rcbSummaryRows,
    rcbClaims: rcbClaimRows,
    performanceAlerts: alerts,
    huddleLogs: huddles,
    assessmentChecklists: assessments.map((a) => ({ ...a, checklistData: parseJson(a.checklistData) })),
    dsrSubmissions: dsr,
    taskOverrides,
    meetings: meetings.map((m) => ({ ...m, attendees: parseJson(m.attendees) })),
    emailLogs: emails.map((e) => ({ ...e, toAddresses: parseJson(e.toAddresses) })),
  });
}
