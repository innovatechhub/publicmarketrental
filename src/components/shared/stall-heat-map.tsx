import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/features/auth/auth-context";
import { fetchVendorOptions, saveStall } from "@/integrations/supabase/admin-service";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import type { AdminStallRecord } from "@/integrations/supabase/admin-service";
import { MAP_SHEETS } from "./stall-map-layouts";
import type { MapSheet, PlanStall, PlanText, Point } from "./stall-map-layouts";

interface StallHeatMapProps {
  stalls: AdminStallRecord[];
  onEdit?: (id: string) => void;
}

interface PanelState { stall: AdminStallRecord | null; stallNum: string }

type StatusKey = "available" | "occupied" | "reserved" | "under_maintenance" | "inactive" | "unknown";

function normalizeStatus(status: string): StatusKey {
  const s = status.toLowerCase().replace(/\s+/g, "_");
  if (s === "available") return "available";
  if (s === "occupied") return "occupied";
  if (s === "reserved") return "reserved";
  if (s === "under_maintenance") return "under_maintenance";
  if (s === "inactive") return "inactive";
  return "unknown";
}

const STATUS_STYLES: Record<StatusKey, { fill: string; border: string; text: string; dot: string; label: string }> = {
  available:         { fill: "#bbf7d0", border: "#16a34a", text: "#14532d", dot: "#16a34a", label: "Available" },
  occupied:          { fill: "#fecaca", border: "#dc2626", text: "#7f1d1d", dot: "#dc2626", label: "Occupied" },
  reserved:          { fill: "#fef08a", border: "#ca8a04", text: "#713f12", dot: "#ca8a04", label: "Reserved" },
  under_maintenance: { fill: "#fed7aa", border: "#ea580c", text: "#431407", dot: "#ea580c", label: "Under Maintenance" },
  inactive:          { fill: "#e5e7eb", border: "#9ca3af", text: "#374151", dot: "#9ca3af", label: "Inactive" },
  unknown:           { fill: "#bfdbfe", border: "#93c5fd", text: "#1e40af", dot: "#93c5fd", label: "No Record" },
};

// ─── Sub-components ───────────────────────────────────────────────────────────

const toPoints = (points: Point[]) => points.map((p) => p.join(",")).join(" ");

function PlanStallShape({ shape, stall, onSelect }: {
  shape: PlanStall;
  stall?: AdminStallRecord;
  onSelect: (stall: AdminStallRecord, stallNum: string) => void;
}) {
  const ss = STATUS_STYLES[stall ? normalizeStatus(stall.status) : "unknown"];
  const label = stall ? `${stall.stall} — ${stall.status}` : `Stall ${shape.num} — no record`;
  const number = (
    <text dominantBaseline="central" fill={stall ? ss.text : "#6b7280"} fontSize={shape.size} fontWeight={700}
      pointerEvents="none" textAnchor="middle" x={shape.x} y={shape.y}>
      {shape.num}
    </text>
  );

  // A stall with no record still belongs on the plan, but there is nothing to open
  if (!stall) {
    return <g><title>{label}</title><polygon fill="#fff" points={toPoints(shape.points)} />{number}</g>;
  }

  const open = () => onSelect(stall, shape.num);
  return (
    <g aria-label={label} className="group cursor-pointer outline-none" onClick={open} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
      <title>{label}</title>
      <polygon className="stroke-transparent group-hover:stroke-[#1e3a8a] group-focus-visible:stroke-[#1e3a8a]"
        fill={ss.fill} points={toPoints(shape.points)} strokeWidth={5} vectorEffect="non-scaling-stroke" />
      {number}
    </g>
  );
}

const TEXT_STYLES: Record<PlanText["kind"], { fill: string; fontWeight: number; letterSpacing?: string }> = {
  note: { fill: "#475569", fontWeight: 500 },
  area: { fill: "#0f172a", fontWeight: 600 },
  view: { fill: "#9ca3af", fontWeight: 700, letterSpacing: "0.12em" }, // light gray on a white banner
};

function PlanDrawing({ sheet, stallMap, onSelect }: {
  sheet: MapSheet;
  stallMap: Map<string, AdminStallRecord>;
  onSelect: (stall: AdminStallRecord, stallNum: string) => void;
}) {
  const [, , viewWidth, viewHeight] = sheet.viewBox;
  return (
    <svg aria-label={`${sheet.label} stall map`} className="mx-auto block select-none bg-white" role="group"
      height={Math.round(sheet.width * viewHeight / viewWidth)} viewBox={sheet.viewBox.join(" ")} width={sheet.width}>
      {sheet.bands.map((points, i) => <polygon fill="#e2e8f0" key={i} points={toPoints(points)} />)}
      {sheet.stalls.map((shape) => (
        <PlanStallShape key={shape.num} onSelect={onSelect} shape={shape} stall={stallMap.get(shape.num)} />
      ))}
      <g fill="none" pointerEvents="none">
        {sheet.lines.map((line, i) => (
          <polyline key={i} points={toPoints(line.points)} stroke={line.thin ? "#64748b" : "#334155"}
            strokeLinejoin="round" strokeWidth={line.thin ? 0.8 : 1.5} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      <g pointerEvents="none">
        {sheet.boxes.map((b, i) => (
          <rect height={b.h} key={i} rx={b.kind === "view" ? 6 : 0} width={b.w} x={b.x} y={b.y}
            fill={b.kind === "view" ? "#fff" : b.kind === "column" ? "#334155" : "none"}
            stroke={b.kind === "post" ? "#334155" : "none"} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {sheet.texts.map((t, i) => (
          <text {...TEXT_STYLES[t.kind]} dominantBaseline="central" fontSize={t.size} key={i} textAnchor="middle"
            transform={t.rotate ? `rotate(${t.rotate} ${t.x} ${t.y})` : undefined} x={t.x} y={t.y}>
            {t.text}
          </text>
        ))}
      </g>
    </svg>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pt-2.5 pb-3 border-t border-gray-100 bg-white">
      {(Object.entries(STATUS_STYLES) as [StatusKey, typeof STATUS_STYLES[StatusKey]][])
        .filter(([key]) => key === "available" || key === "occupied" || key === "under_maintenance")
        .map(([, s]) => (
        <div className="flex items-center gap-1.5" key={s.label}>
          <span className="inline-block h-3 w-3 rounded-sm border" style={{ background: s.fill, borderColor: s.border }} />
          <span className="text-[11px] font-medium" style={{ color: s.text }}>{s.label}</span>
        </div>
      ))}
    </div>
  );
}

// ── Stall Modal ───────────────────────────────────────────────────────────────
// ── Shared field wrapper ──────────────────────────────────────────────────────
function MF({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-gray-200 bg-[#f8faff] px-3 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:border-[#1e3a8a] focus:bg-white transition";
const selectCls = inputCls + " cursor-pointer";

// ── Stall modal — shows occupant info if occupied, assign-vendor form if available ─
function StallModal({ stall, stallNum, onClose }: {
  stall: AdminStallRecord | null;
  stallNum: string;
  onEdit?: (id: string) => void;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const displayName = stall ? stall.stall : `Stall ${stallNum}`;
  const statusOccupied = stall ? normalizeStatus(stall.status) === "occupied" : false;
  // Occupied stalls with no vendor linked fall through to the assign form
  const isOccupied = statusOccupied && !!stall?.currentVendorId;
  const isUnlinked = statusOccupied && !isOccupied;

  const [selectedVendorId, setSelectedVendorId] = useState("");

  const { data: vendorOptions = [], isPending: loadingVendors } = useQuery({
    queryKey: ["admin-vendor-options"],
    queryFn: fetchVendorOptions,
    enabled: isSupabaseConfigured && !isOccupied,
  });

  const assign = useMutation({
    mutationFn: () => {
      if (!stall) return Promise.reject(new Error("Stall record not found in database."));
      if (!selectedVendorId) return Promise.reject(new Error("Please select a vendor."));
      return saveStall(user!.id, {
        stallId: stall.id,
        sectionId: stall.sectionId,
        stallNumber: stall.stallNumber,
        stallType: stall.type,
        monthlyRate: stall.rate,
        status: "occupied",
        notes: stall.notes,
        vendorId: selectedVendorId,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-stalls"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-live"] }),
      ]);
      toast.success(`Vendor assigned to ${displayName}`);
      onClose();
    },
    onError: (e) => toast.error(String(e)),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="relative bg-white rounded-xl shadow-2xl w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 460, maxHeight: "92vh", display: "flex", flexDirection: "column" }}
      >
        {/* ── Header ── */}
        <div className="px-7 pt-6 pb-4 border-b-2" style={{ borderColor: isOccupied ? "#dc2626" : "#1e3a8a" }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold tracking-wide" style={{ color: isOccupied ? "#dc2626" : "#1e3a8a" }}>
              {isOccupied ? "CURRENT OCCUPANT" : "ASSIGN VENDOR"}
            </h2>
            <button className="text-gray-400 hover:text-gray-600 transition text-xl font-light leading-none" onClick={onClose} type="button">×</button>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="px-7 py-5 overflow-y-auto flex flex-col gap-4">
          <MF label="Stall Number">
            <input className={inputCls + " bg-gray-50 text-gray-500 cursor-not-allowed"} readOnly value={displayName} />
          </MF>

          {isOccupied ? (
            /* ── Occupied: show read-only current occupant info ── */
            <>
              <div style={{ background: "#fff7f7", border: "1px solid #fecaca", borderRadius: 10, padding: "14px 16px" }}>
                <p style={{ fontSize: 11, fontWeight: 700, color: "#dc2626", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 10 }}>This stall is currently occupied</p>
                <div className="flex flex-col gap-3">
                  <InfoRow label="Vendor / Leaseholder" value={stall?.currentVendorName ?? "—"} />
                  <InfoRow label="Email" value={stall?.currentVendorEmail ?? "—"} />
                  <InfoRow label="Phone" value={stall?.currentVendorPhone ?? "—"} />
                  <InfoRow label="Stall Type" value={stall?.type ?? "—"} />
                  <InfoRow label="Monthly Rate" value={stall?.rate ? `₱${stall.rate.toLocaleString()}` : "—"} />
                  <InfoRow label="Status" value={stall?.status ?? "—"} highlight />
                </div>
              </div>
              <p style={{ fontSize: 12, color: "#6b7280", textAlign: "center" }}>
                To reassign this stall, first change its status to <strong>Available</strong> via the Edit Stall action.
              </p>
            </>
          ) : (
            /* ── Available: pick existing vendor from dropdown ── */
            <>
            {isUnlinked && (
              <p style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 14px", fontSize: 12, color: "#92400e" }}>
                This stall is marked <strong>Occupied</strong> but has no vendor linked to it. Select a vendor below to link one.
              </p>
            )}
            <MF label="Select Vendor" required>
              <select
                className={selectCls}
                disabled={loadingVendors}
                onChange={(e) => setSelectedVendorId(e.target.value)}
                value={selectedVendorId}
              >
                <option value="">{loadingVendors ? "Loading vendors…" : "— Choose a vendor —"}</option>
                {vendorOptions.map((v) => (
                  <option key={v.value} value={v.value}>{v.label}</option>
                ))}
              </select>
            </MF>
            </>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-7 py-4 border-t border-gray-100 flex gap-3">
          {!isOccupied && (
            <button
              className="flex-1 py-3 rounded-lg text-sm font-bold text-white transition hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={!selectedVendorId || assign.isPending}
              onClick={() => assign.mutate()}
              style={{ background: "#1e3a8a" }}
              type="button"
            >
              {assign.isPending ? "ASSIGNING…" : "ASSIGN VENDOR"}
            </button>
          )}
          <button
            className="flex-1 py-3 rounded-lg text-sm font-bold text-gray-700 border border-gray-200 hover:bg-gray-50 transition"
            onClick={onClose}
            type="button"
          >
            {isOccupied ? "CLOSE" : "CANCEL"}
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 12, color: "#6b7280", fontWeight: 500, flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: highlight ? 700 : 600, color: highlight ? "#dc2626" : "#111827", textAlign: "right" }}>{value}</span>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export function StallHeatMap({ stalls, onEdit }: StallHeatMapProps) {
  const [modal, setModal] = useState<PanelState | null>(null);
  const [sheetId, setSheetId] = useState(MAP_SHEETS[0].id);
  const sheet = MAP_SHEETS.find((s) => s.id === sheetId) ?? MAP_SHEETS[0];

  const stallMap = useMemo(() => {
    const map = new Map<string, AdminStallRecord>();
    for (const s of stalls) {
      const status = normalizeStatus(s.status);
      if (status === "available" || status === "occupied" || status === "under_maintenance") {
        map.set(s.stallNumber, s);
      }
    }
    return map;
  }, [stalls]);

  const counts = useMemo(() => {
    const c: Record<StatusKey, number> = { available: 0, occupied: 0, reserved: 0, under_maintenance: 0, inactive: 0, unknown: 0 };
    for (const p of sheet.stalls) {
      const s = stallMap.get(p.num);
      c[s ? normalizeStatus(s.status) : "unknown"]++;
    }
    return c;
  }, [stallMap, sheet]);

  return (
    <div className="flex flex-col rounded-xl border border-gray-200 bg-white overflow-hidden">
      {/* Sheet tabs */}
      <div className="flex flex-wrap gap-1 px-4 pt-3 border-b border-gray-200">
        {MAP_SHEETS.map((s) => (
          <button
            aria-pressed={s.id === sheet.id}
            className="rounded-t-md px-3.5 py-2 text-[13px] font-semibold transition"
            key={s.id}
            onClick={() => setSheetId(s.id)}
            style={s.id === sheet.id ? { background: "#1e3a8a", color: "#fff" } : { color: "#374151" }}
            type="button"
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Summary bar */}
      <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 py-2 border-b border-gray-100 bg-gray-50">
        {(Object.entries(STATUS_STYLES) as [StatusKey, typeof STATUS_STYLES[StatusKey]][])
          .filter(([key]) => key === "available" || key === "occupied" || key === "under_maintenance")
          .map(([key, s]) => counts[key] > 0 ? (
            <div className="flex items-center gap-1.5 text-xs" key={key}>
              <span className="h-2 w-2 rounded-full" style={{ background: s.dot }} />
              <span className="text-gray-600 font-medium">{s.label}</span>
              <span className="font-bold" style={{ color: s.text }}>{counts[key]}</span>
            </div>
          ) : null)}
        {counts.unknown > 0 ? (
          <span className="text-xs text-gray-500">
            {counts.unknown} of {sheet.stalls.length} stalls on this sheet have no record ({stalls.length} stall records loaded)
          </span>
        ) : null}
      </div>

      {/* Scrollable map */}
      <div className="overflow-auto">
        <PlanDrawing onSelect={(stall, stallNum) => setModal({ stall, stallNum })} sheet={sheet} stallMap={stallMap} />
      </div>

      <Legend />

      {modal ? (
        <StallModal
          onClose={() => setModal(null)}
          onEdit={onEdit}
          stall={modal.stall}
          stallNum={modal.stallNum}
        />
      ) : null}
    </div>
  );
}
