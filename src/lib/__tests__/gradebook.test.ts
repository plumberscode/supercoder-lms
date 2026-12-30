import { describe, it, expect } from "vitest";
import { buildStudentProfile, relativeTime, scoreTone, summarizeStudents } from "@/lib/gradebook";

const NOW = new Date("2026-10-31T06:00:00Z"); // 31 Okt 14.00 WITA
const daysAgo = (n: number, hours = 0) =>
  new Date(NOW.getTime() - n * 86400000 - hours * 3600000).toISOString();

const catalog = {
  subjects: [
    { id: "s1", title: "Python" },
    { id: "s2", title: "Web" },
  ],
  modules: [
    { id: "m1", subject_id: "s1", title: "Dasar", order_index: 1, programs: ["supercoder", "minas"] },
    { id: "m2", subject_id: "s1", title: "Lanjut", order_index: 2, programs: null },
    { id: "m3", subject_id: "s2", title: "HTML", order_index: 1, programs: ["minas"] },
  ],
  lessons: [
    { id: "l1", module_id: "m1", title: "Print", type: "code", order_index: 1 },
    { id: "l2", module_id: "m1", title: "Kuis Dasar", type: "quiz", order_index: 2 },
    { id: "l3", module_id: "m2", title: "Fungsi", type: "code", order_index: 1, xp_reward: 40 },
    { id: "l4", module_id: "m3", title: "Tag", type: "html", order_index: 1 },
  ],
  quizzes: [{ id: "q2", lesson_id: "l2" }],
};

const student = (id: string, program: string) => ({
  id,
  full_name: id.toUpperCase(),
  username: id,
  email: `${id}@x.id`,
  program,
  xp: 100,
  level: 2,
});

const sub = (student_id: string, content_id: string, type: string, score: number | null, at: string) => ({
  student_id,
  content_id,
  type,
  score,
  submitted_at: at,
});

describe("summarizeStudents", () => {
  it("maps quiz submissions to lessons, keeps the best score and counts program totals", () => {
    const [a, b] = summarizeStudents({
      ...catalog,
      now: NOW,
      students: [student("a", "supercoder"), student("b", "minas")],
      submissions: [
        sub("a", "l1", "code", 40, daysAgo(3)),
        sub("a", "l1", "code", 90, daysAgo(2)),
        sub("a", "q2", "quiz", 80, daysAgo(1)),
        sub("b", "l4", "web", 75, daysAgo(0, 2)),
      ],
    });

    // Supercoder: l1, l2, l3 (m2 tanpa programs = supercoder). MINAS: l1, l2, l4.
    expect(a.total).toBe(3);
    expect(a.done).toBe(2);
    expect(a.pct).toBe(67);
    expect(a.lastLesson).toEqual({ title: "Kuis Dasar", subject: "Python", source: "Kuis", score: 80, xp: null });
    expect(a.avg30).toBe(85);
    expect(b.total).toBe(3);
    expect(b.done).toBe(1);
    expect(b.attention).toBeNull();
  });

  it("scores the selected subject but keeps activity from all subjects", () => {
    const [b] = summarizeStudents({
      ...catalog,
      subjectId: "s1",
      now: NOW,
      students: [student("b", "minas")],
      submissions: [sub("b", "l4", "web", 75, daysAgo(1))],
    });
    expect(b.total).toBe(2);
    expect(b.done).toBe(0);
    expect(b.avg30).toBeNull();
    // Aktif di mapel lain tetap terhitung aktif, bukan "belum pernah mengerjakan".
    expect(b.lastActivityAt).toBe(daysAgo(1));
    expect(b.lastLesson?.subject).toBe("Web");
    expect(b.weekly[7]).toBe(1);
    expect(b.attention).toBeNull();
  });

  it("buckets activity into 8 rolling weeks, oldest first", () => {
    const [a] = summarizeStudents({
      ...catalog,
      now: NOW,
      students: [student("a", "supercoder")],
      submissions: [
        sub("a", "l1", "code", 90, daysAgo(0, 1)),
        sub("a", "l1", "code", 95, daysAgo(6)),
        sub("a", "l3", "code", 70, daysAgo(8)),
        sub("a", "l3", "code", 70, daysAgo(60)),
      ],
    });
    expect(a.weekly).toEqual([0, 0, 0, 0, 0, 0, 1, 2]);
    expect(a.passedThisWeek).toBe(1);
  });

  it("flags students who need attention", () => {
    const rows = summarizeStudents({
      ...catalog,
      now: NOW,
      students: [student("idle", "supercoder"), student("low", "supercoder"), student("new", "supercoder")],
      submissions: [
        sub("idle", "l1", "code", 90, daysAgo(9)),
        sub("low", "l1", "code", 50, daysAgo(1)),
      ],
    });
    expect(rows.map((r) => r.attention)).toEqual([
      "Tidak aktif 9 hari",
      "Rata-rata di bawah 70",
      "Belum pernah mengerjakan",
    ]);
  });
});

describe("akun admin dan guru", () => {
  const admin = { ...student("adm", "teaser"), role: "admin" };
  const submissions = [
    sub("adm", "l1", "code", 90, daysAgo(20)),
    sub("adm", "l4", "web", 30, daysAgo(20)),
  ];

  it("counts every module regardless of program and never flags attention", () => {
    const [row, unused] = summarizeStudents({
      ...catalog,
      now: NOW,
      students: [admin, { ...student("guru", "teaser"), role: "teacher" }],
      submissions,
    });
    expect(row).toMatchObject({ role: "admin", total: 4, done: 1, pct: 25, attention: null });
    expect(unused).toMatchObject({ role: "teacher", total: 4, attention: null });
  });

  it("shows all lessons in the profile", () => {
    const p = buildStudentProfile({ ...catalog, now: NOW, role: "admin", program: "teaser", submissions });
    expect(p.total).toBe(4);
    expect(p.done).toBe(1);
    expect(p.subjects.map((s) => s.id).sort()).toEqual(["s1", "s2"]);
  });
});

describe("buildStudentProfile", () => {
  const profile = buildStudentProfile({
    ...catalog,
    program: "supercoder",
    now: NOW,
    submissions: [
      sub("a", "l1", "code", 40, daysAgo(3)),
      { ...sub("a", "l1", "code", 90, daysAgo(2)), id: "s-90", feedback: "Bagus" },
      sub("a", "l1", "lesson", 95, daysAgo(2, -1)),
      sub("a", "q2", "quiz", 60, daysAgo(1)),
      sub("a", "q2", "quiz", 65, daysAgo(0, 1)),
    ],
  });

  it("groups scores by source", () => {
    const bySource = Object.fromEntries(profile.sources.map((s) => [s.type, s]));
    expect(bySource.code).toMatchObject({ lessons: 1, avg: 90, passed: 1 });
    // l1 tidak punya bobot XP, jadi nilai guru 95 adalah XP, bukan nilai 0–100.
    expect(bySource.lesson).toMatchObject({ lessons: 1, avg: null, passed: 1, xpLessons: 1, xp: 95 });
    expect(bySource.quiz).toMatchObject({ lessons: 1, avg: 65, passed: 0 });
    expect(bySource.project).toMatchObject({ lessons: 0, avg: null });
  });

  it("numbers attempts per lesson and source, newest first", () => {
    expect(profile.timeline.map((t) => [t.lesson, t.source, t.attempt])).toEqual([
      ["Kuis Dasar", "Kuis", 2],
      ["Kuis Dasar", "Kuis", 1],
      ["Print", "Nilai Guru", 1],
      ["Print", "Coding", 2],
      ["Print", "Coding", 1],
    ]);
    expect(profile.timeline[3]).toMatchObject({ feedback: "Bagus", type: "code", submissionId: "s-90" });
    expect(profile.timeline[4].submissionId).toBeNull();
  });

  it("lists lessons to retry and progress per subject", () => {
    expect(profile.retry).toEqual([
      expect.objectContaining({ title: "Kuis Dasar", score: 65, attempts: 2 }),
    ]);
    expect(profile.total).toBe(3);
    expect(profile.done).toBe(1);
    expect(profile.subjects.map((s) => [s.title, s.done, s.total])).toEqual([["Python", 1, 3]]);
    expect(profile.attempts).toBe(5);
  });

  it("treats teacher scores on lessons without an XP weight as XP, not grades", () => {
    const p = buildStudentProfile({
      ...catalog,
      program: "supercoder",
      now: NOW,
      submissions: [
        // Mis. "Figma Recipe Page (20 XP)": guru mengisi 20 = XP penuh, bukan nilai 20/100.
        sub("a", "l1", "lesson", 20, daysAgo(2)),
        // l3 punya bobot XP, jadi nilai guru berskala 0–100: 60 belum lulus.
        sub("a", "l3", "lesson", 60, daysAgo(1)),
      ],
    });
    expect(p.retry.map((r) => r.title)).toEqual(["Fungsi"]);
    expect(p.done).toBe(1);
    expect(p.avg).toBe(60);
    expect(p.timeline.map((t) => [t.lesson, t.score, t.xp])).toEqual([
      ["Fungsi", 60, null],
      ["Print", null, 20],
    ]);
    const print = p.subjects[0].modules[0].lessons[0];
    expect(print).toMatchObject({ title: "Print", passed: true, score: null, xp: 20 });

    const [row] = summarizeStudents({
      ...catalog,
      now: NOW,
      students: [student("a", "supercoder")],
      submissions: [sub("a", "l1", "lesson", 20, daysAgo(1))],
    });
    expect(row).toMatchObject({ done: 1, avg30: null, failing: 0, attention: null });
    expect(row.lastLesson).toMatchObject({ score: null, xp: 20 });
  });

  it("counts active WITA days and streaks this month", () => {
    // Aktif 28, 29, 30, dan 31 Okt (WITA): empat hari berturut-turut.
    expect(profile.activeDaysThisMonth).toBe(4);
    expect(profile.longestStreakThisMonth).toBe(4);
  });
});

describe("helpers", () => {
  it("formats relative time in Indonesian", () => {
    expect(relativeTime(null, NOW)).toBe("Belum pernah");
    expect(relativeTime(daysAgo(0, 2), NOW)).toBe("2 jam lalu");
    expect(relativeTime(daysAgo(1), NOW)).toBe("Kemarin");
    expect(relativeTime(daysAgo(9), NOW)).toBe("9 hari lalu");
  });

  it("colors scores consistently", () => {
    expect([scoreTone(70), scoreTone(69), scoreTone(49), scoreTone(null)]).toEqual([
      "good",
      "warn",
      "bad",
      "none",
    ]);
  });
});
