import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GradebookRow } from "@/lib/gradebook";
import StudentTable from "../StudentTable";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

const NOW = "2026-10-31T06:00:00Z";
const row = (id: string, role: string, program: string, avg30: number): GradebookRow => ({
  id,
  name: id,
  username: id,
  email: `${id}@x.id`,
  role,
  program,
  xp: 0,
  level: 1,
  lastActivityAt: NOW,
  lastLesson: null,
  done: 0,
  total: 4,
  pct: 0,
  avg30,
  avgPrev30: null,
  weekly: [0, 0, 0, 0, 0, 0, 0, 1],
  passedThisWeek: 1,
  failing: 0,
  attention: null,
});
const rows = [
  row("Budi", "student", "supercoder", 80),
  row("Citra", "student", "minas", 90),
  row("Bos", "admin", "supercoder", 10),
];

const renderTable = () =>
  render(
    <StudentTable
      rows={rows}
      subjects={[]}
      subjectId=""
      now={NOW}
      initial={{ q: "", program: "", status: "all", sort: "" }}
    />,
  );

describe("StudentTable", () => {
  it("lists admins with a role label but keeps them out of the class stats", () => {
    renderTable();
    expect(screen.getByText("Bos")).toBeTruthy();
    expect(screen.getByText("Admin")).toBeTruthy();
    expect(screen.getByText("/ 2 siswa")).toBeTruthy();
    expect(screen.getByText("85")).toBeTruthy(); // rata-rata 80 & 90, tanpa nilai admin
  });

  it("filters by student, program and staff", async () => {
    renderTable();
    await userEvent.click(screen.getByRole("button", { name: "Supercoder" }));
    expect(screen.queryByText("Budi")).toBeTruthy();
    expect(screen.queryByText("Bos")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Admin & Guru" }));
    expect(screen.queryByText("Bos")).toBeTruthy();
    expect(screen.queryByText("Budi")).toBeNull();
    expect(screen.queryByText("Rata-rata nilai 30 hari")).toBeNull();
  });
});
