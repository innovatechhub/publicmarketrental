// The five printed floor plans, redrawn. Sheets keep the orientation of the plans in the
// document. Coordinates were traced from photos of the plans (each sheet has its own
// coordinate space, see the note above it), so to fix a wall, edit its points.
// The plans are marked "not to scale".

export type Point = [number, number];

export interface PlanStall { num: string; points: Point[]; x: number; y: number; size: number }
export interface PlanLine { points: Point[]; thin: boolean }
export interface PlanText {
  text: string; x: number; y: number; size: number; rotate: number;
  kind: "note" | "area" | "view"; // small drawing note, zone name, or the white text of a view banner
}
export interface PlanBox { x: number; y: number; w: number; h: number; kind: "post" | "column" | "view" }
export interface MapSheet {
  id: string;
  label: string;
  viewBox: [number, number, number, number];
  width: number; // on-screen width in pixels; the map scrolls instead of shrinking
  stalls: PlanStall[];
  lines: PlanLine[];
  bands: Point[][]; // gravel strips
  boxes: PlanBox[];
  texts: PlanText[];
}

// ── Drawing helpers ──────────────────────────────────────────────────────────
function createPen(sheet: MapSheet, numberSize: number, scale = 1, dx = 0, dy = 0) {
  const at = ([x, y]: Point): Point => [dx + x * scale, dy + y * scale];

  const wall = (...points: Point[]) => { sheet.lines.push({ points: points.map(at), thin: false }); };
  const detail = (...points: Point[]) => { sheet.lines.push({ points: points.map(at), thin: true }); };

  const stall = (num: number, points: Point[], label?: Point, size = numberSize) => {
    const middle: Point = label ?? [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ];
    const [x, y] = at(middle);
    sheet.stalls.push({ num: String(num), points: points.map(at), x, y, size: size * scale });
  };

  // Stalls stacked downwards. rows: [wall y, left x, right x]. Lines listed in `open` have no wall.
  const stack = (numbers: number[], rows: [number, number, number][], open: number[] = []) => {
    numbers.forEach((num, i) => {
      const [y0, l0, r0] = rows[i], [y1, l1, r1] = rows[i + 1];
      stall(num, [[l0, y0], [r0, y0], [r1, y1], [l1, y1]]);
    });
    rows.forEach(([y, left, right], i) => { if (!open.includes(i)) wall([left, y], [right, y]); });
    wall(...rows.map(([y, left]): Point => [left, y]));
    wall(...rows.map(([y, , right]): Point => [right, y]));
  };

  // Stalls in a grid. nodes[row][column] are wall corners; numbers[row][column] are the cells.
  const grid = (numbers: number[][], nodes: Point[][]) => {
    numbers.forEach((cells, r) => cells.forEach((num, c) => {
      stall(num, [nodes[r][c], nodes[r][c + 1], nodes[r + 1][c + 1], nodes[r + 1][c]]);
    }));
    nodes.forEach((points) => wall(...points));
    nodes[0].forEach((_, c) => wall(...nodes.map((points) => points[c])));
  };

  // A row of equally tall stalls whose top and bottom walls slope evenly: [left y, right y]
  const run = (numbers: number[], xs: number[], top: [number, number], bottom: [number, number]) => {
    const slope = ([from, to]: [number, number]) =>
      xs.map((x): Point => [x, from + (to - from) * (x - xs[0]) / (xs[xs.length - 1] - xs[0])]);
    grid([numbers], [slope(top), slope(bottom)]);
  };

  // Stair treads: `count` gaps drawn as flat lines, or as upright lines
  const steps = (x0: number, y0: number, x1: number, y1: number, count: number, upright = false) => {
    for (let i = 0; i <= count; i++) {
      if (upright) detail([x0 + (x1 - x0) * i / count, y0], [x0 + (x1 - x0) * i / count, y1]);
      else detail([x0, y0 + (y1 - y0) * i / count], [x1, y0 + (y1 - y0) * i / count]);
    }
  };

  const text = (value: string, x: number, y: number, size: number, rotate: number, kind: PlanText["kind"]) => {
    const [px, py] = at([x, y]);
    sheet.texts.push({ text: value, x: px, y: py, size: size * scale, rotate, kind });
  };
  const note = (value: string, x: number, y: number, size: number, rotate = 0) => text(value, x, y, size, rotate, "note");
  const area = (value: string, x: number, y: number, size: number, rotate = 0) => text(value, x, y, size, rotate, "area");

  const box = (x: number, y: number, w: number, h: number, kind: PlanBox["kind"]) => {
    const [px, py] = at([x, y]);
    sheet.boxes.push({ x: px, y: py, w: w * scale, h: h * scale, kind });
  };
  // Square building posts, given by their centres
  const posts = (kind: "post" | "column", size: number, ...centres: Point[]) =>
    centres.forEach(([x, y]) => box(x - size / 2, y - size / 2, size, size, kind));

  // A blue "which side you are facing" banner
  const banner = (value: string, x: number, y0: number, y1: number, rotate: number) => {
    box(x, y0, 40, y1 - y0, "view");
    text(value, x + 20, (y0 + y1) / 2, 22, rotate, "view");
  };

  const band = (...points: Point[]) => { sheet.bands.push(points.map(at)); };

  return { wall, detail, stall, stack, grid, run, steps, note, area, posts, banner, band };
}

function createSheet(id: string, label: string, viewBox: MapSheet["viewBox"], width: number): MapSheet {
  return { id, label, viewBox, width, stalls: [], lines: [], bands: [], boxes: [], texts: [] };
}

const range = (from: number, to: number) =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + (from <= to ? i : -i));

// x position along a bent wall given as [y, x] pairs
function bend(path: [number, number][], y: number): number {
  const next = path.findIndex(([py]) => py >= y);
  if (next <= 0) return path[next === 0 ? 0 : path.length - 1][1];
  const [y0, x0] = path[next - 1], [y1, x1] = path[next];
  return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
}

// ── 1. Ground floor, annex (photo pixels) ────────────────────────────────────
function annexGround(): MapSheet {
  const sheet = createSheet("annex-ground", "Ground Floor – Annex", [90, 185, 1330, 1665], 940);
  const p = createPen(sheet, 19);

  p.banner("FRONT VIEW", 98, 246, 1083, -90);
  p.banner("SEAWALL VIEW", 1375, 316, 1555, 90);

  // Property line and courtyard edge
  p.detail([338, 244], [1332, 201], [1336, 315]);
  p.detail([605, 1085], [636, 1432]);

  // Left wing
  p.stack(range(12, 7), [[246, 186, 278], [303, 184, 277], [361, 182, 275], [420, 181, 274], [479, 180, 273], [538, 178, 272], [598, 178, 272]]);
  p.stack(range(6, 1), [[736, 178, 272], [796, 180, 273], [855, 183, 275], [914, 186, 278], [972, 190, 282], [1028, 196, 286], [1083, 200, 288]]);
  p.wall([186, 246], [170, 247], [161, 257], [150, 636], [163, 646], [178, 646], [178, 687], [160, 687], [150, 697], [162, 940], [175, 1075], [185, 1083], [200, 1083]);
  p.wall([278, 246], [338, 246], [338, 336], [278, 336], [278, 246]);
  p.steps(282, 268, 334, 294, 8, true);
  p.detail([282, 281], [334, 281]);
  p.wall([272, 598], [292, 598], [292, 736], [272, 736]);
  p.detail([225, 598], [225, 722]);
  p.steps(225, 638, 270, 698, 10);
  p.detail([247, 638], [247, 698]);
  p.stall(751, [[196, 630], [232, 630], [232, 678], [196, 678]], undefined, 15);
  p.wall([196, 630], [232, 630], [232, 678], [196, 678], [196, 630]);
  p.detail([314, 336], [322, 972], [343, 972]);
  p.note("MAIN HALLWAY", 303, 665, 13, 90);
  p.wall([288, 1083], [607, 1085], [605, 974], [343, 974], [343, 1083]);
  p.steps(290, 1038, 343, 1064, 9, true);
  p.note("STAIR (L)", 314, 1008, 12, 90);

  // 35–39
  p.grid([range(35, 39)], [1013, 1083].map((y) => [346, 388, 429, 470, 511, 553].map((x): Point => [x, y])));
  p.wall([343, 998], [605, 998]);

  // Centre block. Rows: [y, left x, middle x, right x]
  const centre = (left: number[], right: number[], rows: [number, number, number, number][]) =>
    p.grid(left.map((num, i) => [num, right[i]]), rows.map(([y, a, b, c]): Point[] => [[a, y], [b, y], [c, y]]));
  centre(range(195, 188), range(170, 177), [
    [816, 1055, 1097, 1141], [858, 1053, 1096, 1139], [900, 1050, 1093, 1137], [941, 1048, 1091, 1135], [981, 1046, 1089, 1133],
    [1021, 1044, 1087, 1131], [1061, 1042, 1085, 1129], [1101, 1040, 1083, 1127], [1142, 1040, 1082, 1126],
  ]);
  centre(range(187, 183), range(178, 182), [
    [1170, 1043, 1085, 1128], [1208, 1044, 1087, 1129], [1247, 1045, 1088, 1131], [1286, 1046, 1089, 1133], [1325, 1047, 1090, 1134], [1365, 1048, 1091, 1136],
  ]);
  p.wall([1040, 1142], [1042, 1170]);
  p.wall([1126, 1142], [1128, 1170]);

  // Right wing. The plan has no wall between 40|41, 47|48 and 51|52.
  p.stack(range(62, 50), [
    [360, 1230, 1322], [404, 1231, 1323], [450, 1232, 1325], [496, 1233, 1327], [543, 1234, 1329], [590, 1234, 1330], [637, 1235, 1330],
    [685, 1233, 1329], [733, 1232, 1327], [781, 1230, 1325], [829, 1228, 1323], [876, 1226, 1319], [923, 1222, 1316], [969, 1219, 1313],
  ], [11]);
  p.stack(range(49, 40), [
    [1033, 1213, 1306], [1077, 1209, 1301], [1122, 1208, 1298], [1167, 1211, 1303], [1214, 1215, 1308], [1262, 1218, 1311],
    [1310, 1220, 1314], [1357, 1222, 1316], [1407, 1224, 1317], [1455, 1225, 1317], [1503, 1224, 1317],
  ], [2, 9]);
  p.wall([1211, 315], [1216, 482], [1216, 650], [1211, 790], [1202, 1000], [1191, 1103], [1195, 1183], [1203, 1317], [1207, 1443], [1200, 1445]);
  p.wall([1211, 315], [1345, 316], [1356, 706], [1362, 884], [1362, 950], [1340, 1113], [1326, 1115], [1326, 1135], [1334, 1300], [1343, 1555], [1200, 1553]);
  p.detail([1334, 316], [1339, 600], [1339, 864], [1352, 884], [1350, 950], [1328, 1100]);
  p.wall([1228, 316], [1252, 316], [1252, 360], [1228, 360], [1228, 316]);
  p.detail([1228, 338], [1252, 338]);
  p.detail([1240, 316], [1240, 360]);
  p.steps(1274, 318, 1304, 338, 6, true);
  p.steps(1274, 338, 1320, 358, 9, true);
  p.note("ALLEY", 1266, 981, 12);
  p.wall([1217, 991], [1307, 991], [1306, 1033]);
  p.wall([1217, 991], [1213, 1033]);
  p.detail([1215, 1012], [1260, 1012]);
  p.detail([1260, 991], [1260, 1033]);
  p.detail([1284, 991], [1284, 1012], [1260, 1012]);
  p.steps(1266, 1014, 1302, 1031, 8, true);
  p.note("PWD", 1272, 1002, 9);
  p.wall([1224, 1503], [1224, 1537], [1317, 1537], [1317, 1503]);
  p.detail([1242, 1521], [1343, 1521]);
  p.wall([1206, 1544], [1318, 1544], [1318, 1555]);
  p.steps(1200, 1458, 1223, 1485, 6);
  p.steps(1200, 1505, 1223, 1540, 8);
  p.wall([1200, 1443], [1223, 1443], [1223, 1553], [1200, 1553], [1200, 1443]);
  for (const [x, y] of [[1342, 618], [1330, 1012], [1327, 1368]]) p.note("C O R R I D O R", x, y, 11, 90);

  // Bottom strip
  const strip = (numbers: number[], xs: number[]) => p.grid([numbers], [1448, 1533].map((y) => xs.map((x): Point => [x, y])));
  strip(range(240, 244), [636, 680, 723, 766, 809, 853]);
  strip(range(245, 248), [940, 984, 1028, 1073, 1117]);
  p.wall([636, 1432], [1200, 1444]);
  p.wall([636, 1432], [636, 1541], [832, 1546], [832, 1556], [940, 1556], [940, 1548], [1200, 1553]);
  p.wall([896, 1451], [940, 1451]);
  p.wall([896, 1451], [896, 1556]);
  p.detail([896, 1493], [940, 1493]);
  p.steps(899, 1520, 938, 1550, 7);
  p.wall([1131, 1446], [1131, 1537], [1117, 1537]);
  p.detail([1117, 1490], [1131, 1490]);

  p.area("RTW", 368, 430, 46, 90);
  p.area("RTW", 995, 1219, 46, 90);
  p.area("HARDWARE/", 1190, 510, 42, 90);
  p.area("GROCERIES/", 1146, 510, 42, 90);
  p.area("CARENDERIA", 1101, 510, 42, 90);
  p.area("GROCERIES", 1002, 1692, 40, 90);
  p.area("CARENDERIA", 748, 1701, 40, 90);
  return sheet;
}

// ── 2. Annex second floor (photo pixels from 40,120 at 1.9×) ─────────────────
function annexSecond(): MapSheet {
  const sheet = createSheet("annex-second", "Annex 2nd Floor", [38, -57, 2508, 3211], 940);
  const left = createPen(sheet, 34);

  left.detail([462, 57], [2229, -34], [2236, 195]);
  left.detail([1052, 1738], [1037, 2432]);

  left.stack(range(13, 18), [[57, 160, 343], [171, 157, 340], [287, 153, 337], [404, 150, 334], [521, 148, 332], [639, 147, 331], [759, 145, 330]]);
  left.stack(range(19, 22), [[1034, 144, 331], [1155, 148, 332], [1274, 155, 336], [1391, 163, 342], [1507, 172, 352]]);
  left.stall(23, [[172, 1507], [365, 1510], [365, 1620], [182, 1618]], [270, 1550]);
  left.stall(24, [[182, 1618], [365, 1620], [370, 1731], [190, 1730]]);
  left.wall([182, 1618], [365, 1620], [370, 1731]);
  left.note("HALLWAY (L)", 272, 1593, 22);
  left.note("STAIR (L)", 420, 1570, 22, 90);
  left.wall([160, 57], [130, 58], [108, 80], [92, 835], [112, 855], [145, 857], [145, 935], [112, 936], [95, 955], [100, 1190], [108, 1300], [130, 1600], [142, 1712], [160, 1730], [1052, 1738]);
  left.wall([343, 57], [463, 57], [458, 237], [337, 237]);
  left.steps(345, 108, 395, 146, 6);
  left.steps(408, 108, 458, 146, 6);
  left.detail([400, 103], [404, 155]);
  left.wall([330, 759], [369, 759], [367, 1036], [331, 1034]);
  left.detail([236, 781], [236, 1012]);
  left.detail([236, 836], [329, 836]);
  left.detail([236, 957], [329, 957]);
  left.steps(238, 838, 277, 890, 7);
  left.steps(238, 904, 277, 955, 7);
  left.wall([172, 1507], [1050, 1515], [1052, 1738]);
  left.wall([485, 1732], [472, 1558], [1048, 1563]);
  left.note("FUNCTION HALL", 762, 1648, 40);
  left.steps(370, 1645, 422, 1688, 6);
  left.steps(432, 1645, 478, 1688, 6);

  // Right wing (traced at 1.45× from photo 1100,200). No wall between 63|64, 70|71 and 74|75.
  const right = createPen(sheet, 27, 1.3103, 2014, 152);
  right.stack(range(85, 73), [
    [103, 173, 311], [171, 175, 314], [240, 176, 316], [311, 177, 318], [381, 178, 320], [453, 178, 320], [525, 177, 320],
    [598, 175, 320], [672, 172, 318], [745, 170, 315], [818, 167, 310], [891, 163, 305], [963, 157, 300], [1033, 152, 294],
  ], [11]);
  right.stack(range(72, 63), [
    [1131, 143, 287], [1197, 139, 278], [1266, 137, 274], [1335, 142, 281], [1406, 148, 287], [1477, 153, 292],
    [1550, 156, 296], [1622, 158, 299], [1697, 162, 302], [1771, 163, 303], [1840, 162, 303],
  ], [2, 9]);
  right.wall([145, 33], [150, 300], [148, 480], [142, 700], [133, 900], [120, 1130], [111, 1240], [125, 1400], [133, 1600], [135, 1783]);
  right.wall([145, 33], [350, 33], [358, 300], [362, 620], [362, 820], [347, 905], [368, 906], [366, 935], [338, 1255], [315, 1256], [316, 1285], [332, 1500], [345, 1700], [347, 1920], [124, 1918]);
  right.detail([336, 34], [345, 350], [348, 620], [348, 872], [333, 873]);
  right.wall([170, 35], [208, 35], [208, 101], [170, 101], [170, 35]);
  right.detail([189, 35], [189, 101]);
  right.detail([170, 68], [208, 68]);
  right.steps(242, 38, 282, 70, 6, true);
  right.steps(248, 70, 312, 100, 9, true);
  right.note("ALLEY", 222, 1049, 18);
  right.wall([150, 1066], [292, 1066], [286, 1131]);
  right.wall([150, 1066], [143, 1131]);
  right.detail([146, 1100], [218, 1100]);
  right.detail([218, 1066], [218, 1131]);
  right.detail([256, 1066], [256, 1100], [285, 1100]);
  right.steps(222, 1102, 280, 1130, 8, true);
  right.note("PWD", 237, 1083, 14);
  right.wall([126, 1752], [162, 1752]);
  right.wall([126, 1752], [124, 1918]);
  right.steps(127, 1775, 161, 1830, 7);
  right.steps(127, 1855, 161, 1915, 8);
  right.wall([162, 1840], [162, 1897], [303, 1897], [303, 1840]);
  right.steps(170, 1843, 298, 1893, 16, true);
  for (const [x, y] of [[332, 497], [316, 1097], [313, 1640]]) right.note("C O R R I D O R", x, y, 15, 90);

  // Bottom strip (traced at 2.6× from photo 560,1360). Nodes: [x, top y, bottom y]
  const bottom = createPen(sheet, 40, 0.7308, 988, 2356);
  const strip = (numbers: number[], nodes: [number, number, number][]) =>
    bottom.grid([numbers], [nodes.map(([x, y]): Point => [x, y]), nodes.map(([x, , y]): Point => [x, y])]);
  strip(range(258, 253), [[96, 130, 334], [213, 133, 338], [329, 136, 341], [446, 139, 344], [565, 142, 348], [682, 144, 352], [801, 147, 355]]);
  strip(range(252, 249), [[920, 151, 359], [1039, 154, 362], [1159, 157, 366], [1280, 159, 369], [1400, 162, 373]]);
  bottom.wall([801, 147], [920, 151]);
  bottom.detail([801, 252], [920, 255]);
  bottom.steps(803, 298, 915, 355, 7);
  bottom.wall([1400, 162], [1438, 163], [1437, 378], [1400, 373]);
  bottom.detail([1400, 268], [1438, 268]);
  bottom.wall([1690, 128], [93, 88], [96, 382], [627, 397], [627, 422], [915, 432], [973, 433], [973, 409], [1520, 425]);
  bottom.detail([95, 368], [1625, 410]);
  bottom.detail([683, 352], [683, 422]);
  bottom.detail([915, 358], [915, 432]);
  bottom.note("ALLEY", 1570, 265, 24, 90);

  left.area("OFFICE", 485, 621, 88, 90);
  left.area("COURT", 661, 1925, 84, 90);
  left.area("RESTAURANT", 2138, 1020, 80, 90);
  left.area("GIFT SHOP", 1220, 2901, 76, 90);
  left.area("CLINIC", 1733, 2888, 84, 90);
  return sheet;
}

// ── 3. Mixed section (photo pixels from 220,270 at 1.7×) ─────────────────────
function mixedSection(): MapSheet {
  const sheet = createSheet("mixed", "Mixed Section", [20, 30, 1880, 2270], 940);
  const p = createPen(sheet, 25);

  // Eight aisle columns, each in three runs. [x at top of run, x at bottom of run]; cells are 49 wide.
  const aisle = (numbers: number[], ys: number[], [from, to]: [number, number]) =>
    p.stack(numbers, ys.map((y): [number, number, number] => {
      const x = from + (to - from) * (y - ys[0]) / (ys[ys.length - 1] - ys[0]);
      return [y, x, x + 49];
    }));
  const upper = (top: number) => range(0, 8).map((i) => top + i * ((729 - top) / 8));
  const middle = [830, 931, 1030, 1127, 1224, 1318, 1412, 1507];
  const lower = [1607, 1707, 1808, 1909, 2010, 2108, 2205];

  // [upper numbers, middle, lower, top y of upper run, upper x, middle x, lower x]
  const aisles: [number[], number[], number[], number, [number, number], [number, number], [number, number]][] = [
    [range(561, 554), range(553, 547), range(546, 541), 131, [167, 168], [169, 192], [185, 175]],
    [range(520, 527), range(528, 534), range(535, 540), 128, [292, 292], [294, 314], [307, 299]],
    [range(519, 512), range(511, 505), range(504, 499), 127, [442, 442], [443, 458], [453, 447]],
    [range(478, 485), range(486, 492), range(493, 498), 126, [566, 566], [567, 578], [574, 570]],
    [range(477, 470), range(469, 463), range(462, 457), 125, [717, 718], [718, 724], [721, 720]],
    [range(436, 443), range(444, 450), range(451, 456), 123, [843, 843], [843, 845], [845, 846]],
    [range(435, 428), range(427, 421), range(420, 415), 121, [995, 995], [994, 993], [993, 997]],
    [range(397, 404), range(405, 411), range(412, 414), 119, [1121, 1121], [1120, 1114], [1117, 1121]],
  ];
  aisles.forEach(([a, b, c, top, ax, bx, cx]) => {
    aisle(a, upper(top), ax);
    aisle(b, middle, bx);
    aisle(c, lower.slice(0, c.length + 1), cx);
  });

  // 371–396 block, whose walls bend with the sheet: [y, x]
  const outer: [number, number][] = [[116, 1275], [723, 1275], [825, 1275], [1127, 1270], [1512, 1263], [1612, 1268], [1921, 1273]];
  const shared: [number, number][] = [[116, 1376], [723, 1377], [825, 1376], [1127, 1371], [1512, 1360], [1612, 1366], [1921, 1373]];
  const inner: [number, number][] = [[116, 1479], [723, 1483], [825, 1480], [1127, 1472], [1512, 1458], [1612, 1468], [1921, 1478]];
  const column = (numbers: number[], ys: number[], from: [number, number][], to: [number, number][]) =>
    p.stack(numbers, ys.map((y): [number, number, number] => [y, bend(from, y), bend(to, y)]));
  column(range(396, 391), [116, 216, 317, 418, 519, 621, 723], outer, shared);
  column(range(371, 373), [116, 316, 518, 723], shared, inner);
  column(range(390, 380), [825, 927, 1030, 1127, 1224, 1320, 1415, 1512, 1612, 1714, 1818, 1921], outer, shared);
  column(range(374, 379), [825, 1029, 1224, 1416, 1614, 1820, 1921], shared, inner);

  // 359–370 along the right side
  p.stack(range(370, 359), [
    [113, 1580, 1722], [263, 1583, 1737], [413, 1587, 1761], [565, 1590, 1777], [719, 1588, 1793], [874, 1583, 1805], [1028, 1577, 1814],
    [1177, 1573, 1812], [1322, 1560, 1802], [1465, 1560, 1798], [1617, 1570, 1808], [1770, 1576, 1820], [1927, 1581, 1826],
  ]);

  // Building walls
  p.wall([1713, 55], [40, 75], [42, 300], [60, 700], [62, 1000], [52, 1139], [78, 1439], [70, 1639], [52, 2254], [1146, 2279], [1146, 1969], [1880, 1981], [1846, 1467], [1798, 1465]);
  p.wall([1722, 95], [80, 114], [80, 700], [100, 1139], [115, 1439], [105, 1700], [90, 2219], [1104, 2238], [1104, 1928], [1833, 1938], [1798, 1465]);
  p.wall([1713, 55], [1740, 260], [1763, 411], [1795, 720], [1815, 1028], [1825, 1139], [1800, 1339], [1798, 1465]);
  p.detail([1727, 55], [1754, 260], [1777, 411], [1809, 720], [1829, 1028], [1839, 1139], [1814, 1339], [1812, 1465]);
  // Entrances
  for (const [x, y] of [[361, 71], [918, 65], [1504, 59], [370, 2224], [920, 2234], [1507, 1935]]) p.steps(x, y, x + 50, y + 36, 6);

  p.posts("column", 22, [140, 131], [142, 430], [142, 732], [150, 1031], [170, 1318], [162, 1606], [148, 1907], [150, 2203],
    [1580, 114], [1586, 414], [1584, 721], [1578, 1028], [1562, 1321], [1567, 1615], [1582, 1925], [1085, 2220]);
  p.posts("column", 15, [424, 128], [711, 127], [999, 123], [1289, 119], [460, 2207], [770, 2212], [1084, 1917], [1377, 1922]);

  p.area("JUNK FRUIT", 266, 492, 56, -90);
  p.area("FRUIT", 673, 520, 80, -90);
  p.area("VEGETABLES", 808, 1200, 66, -90);
  p.area("DRIED FISH", 1218, 1442, 70, -90);
  p.area("RTW", 1518, 1434, 80, -90);
  return sheet;
}

// ── 4. Ground floor, main building (photo pixels from 390,30 at 1.8×) ────────
function mainGround(): MapSheet {
  const sheet = createSheet("main-ground", "Ground Floor – Main Building", [20, 10, 1770, 3390], 820);
  const p = createPen(sheet, 29);

  // Fish, meat and frozen rows: three groups each
  const aXs = [148, 232, 316, 399, 483, 566, 650];
  const bXs = [704, 790, 876, 962, 1048];
  const cXs = [1103, 1191, 1279, 1367, 1456, 1544];
  const shift = (xs: number[], by: number) => xs.map((x) => x + by);
  p.run(range(576, 571), aXs, [195, 180], [252, 231]);
  p.run(range(570, 567), bXs, [175, 159], [226, 211]);
  p.run(range(566, 562), shift(cXs, -5), [155, 137], [208, 190]);
  p.run(range(577, 582), aXs, [354, 335], [410, 389]);
  p.run(range(583, 586), bXs, [333, 318], [386, 371]);
  p.run(range(587, 591), cXs, [315, 298], [369, 352]);
  p.run(range(606, 601), aXs, [517, 499], [571, 553]);
  p.run(range(600, 597), bXs, [497, 482], [550, 535]);
  p.run(range(596, 592), cXs, [479, 464], [533, 518]);
  p.run(range(607, 612), aXs, [682, 664], [737, 721]);
  p.run(range(613, 616), bXs, [663, 650], [718, 706]);
  p.run(range(617, 621), shift(cXs, 5), [646, 631], [704, 688]);
  p.run(range(636, 631), aXs, [848, 832], [904, 889]);
  p.run(range(630, 627), shift(bXs, 2), [831, 820], [888, 877]);
  p.run(range(626, 622), shift(cXs, 6), [817, 803], [875, 861]);

  p.run(range(637, 643), [150, 247, 345, 442, 540, 638, 736, 836], [958, 944], [1070, 1058]);
  p.run(range(644, 649), [934, 1036, 1138, 1241, 1345, 1449, 1552], [938, 917], [1051, 1033]);
  const blockXs = [541, 640, 737, 837, 936, 1036, 1139];
  p.grid([range(655, 650), range(656, 661)], [[1175, 1163], [1288, 1277], [1399, 1393]].map(([from, to]) =>
    blockXs.map((x, i): Point => [x, from + (to - from) * i / 6])));

  // Lower half (traced from photo y 900, so 1566 below the upper half)
  const low = createPen(sheet, 29, 1, 0, 1566);
  const row = (xs: number[], ys: number[]) => xs.map((x, i): Point => [x, ys[i]]);
  low.grid([range(674, 669), range(675, 680)], [
    row([178, 272, 367, 461, 555, 649, 742], [103, 102, 102, 101, 100, 100, 99]),
    row([185, 278, 372, 464, 556, 649, 742], [204, 203, 202, 202, 201, 200, 200]),
    row([193, 285, 377, 468, 558, 650, 743], [300, 300, 300, 300, 301, 301, 301]),
  ]);
  low.grid([range(668, 662), range(681, 687)], [
    row([820, 932, 1027, 1124, 1222, 1322, 1422, 1522], [99, 98, 97, 96, 96, 95, 94, 94]),
    row([821, 930, 1025, 1121, 1218, 1315, 1414, 1514], [200, 200, 199, 199, 199, 198, 198, 198]),
    row([821, 928, 1022, 1118, 1213, 1308, 1406, 1505], [300, 300, 300, 300, 301, 301, 301, 301]),
  ]);
  low.grid([range(693, 688)], [
    row([199, 405, 612, 822, 1033, 1249, 1497], [399, 399, 400, 400, 401, 402, 403]),
    row([198, 406, 613, 823, 1038, 1258, 1508], [607, 607, 608, 612, 615, 618, 621]),
  ]);
  low.grid([range(694, 699), range(705, 700)], [
    row([199, 408, 615, 825, 1042, 1263, 1513], [711, 712, 715, 719, 725, 728, 731]),
    row([200, 408, 616, 827, 1045, 1266, 1517], [922, 922, 927, 936, 944, 949, 954]),
    row([200, 409, 618, 829, 1047, 1269, 1523], [1133, 1133, 1138, 1150, 1163, 1170, 1176]),
  ]);
  low.grid([range(706, 711), range(717, 712)], [
    row([198, 409, 619, 831, 1049, 1271, 1524], [1239, 1241, 1247, 1259, 1270, 1278, 1284]),
    row([198, 409, 620, 833, 1052, 1273, 1524], [1452, 1452, 1461, 1476, 1489, 1496, 1501]),
    row([200, 411, 621, 834, 1053, 1274, 1523], [1660, 1663, 1675, 1693, 1705, 1710, 1715]),
  ]);

  // Toilet and stair cores beside 650–661
  p.wall([486, 1176], [150, 1183], [158, 1405], [355, 1403], [487, 1396]);
  p.wall([355, 1181], [355, 1403]);
  p.wall([487, 1250], [487, 1396]);
  p.steps(355, 1262, 486, 1396, 9);
  p.detail([278, 1182], [282, 1305], [348, 1308]);
  p.detail([278, 1244], [348, 1245]);
  p.detail([192, 1186], [195, 1305], [158, 1305]);
  p.note("UP", 420, 1432, 24);
  p.wall([1192, 1160], [1550, 1151], [1544, 1385], [1335, 1388], [1192, 1385]);
  p.wall([1340, 1155], [1332, 1388]);
  p.wall([1192, 1245], [1192, 1385]);
  p.steps(1192, 1250, 1334, 1385, 9);
  p.detail([1342, 1218], [1412, 1216]);
  p.detail([1342, 1275], [1412, 1272]);
  p.detail([1412, 1155], [1412, 1335], [1445, 1368]);
  p.detail([1510, 1153], [1510, 1316], [1546, 1316]);
  p.note("UP", 1262, 1427, 24);

  // Ramp on the right of the lower half
  low.detail([1522, 95], [1752, 95], [1722, 380], [1745, 870], [1748, 1580], [1630, 1580]);
  low.detail([1573, 197], [1573, 148], [1688, 148], [1688, 197]);
  low.wall([1622, 197], [1606, 450], [1626, 790], [1632, 1200], [1636, 1580]);
  low.steps(1530, 202, 1600, 785, 34);
  low.steps(1645, 202, 1714, 785, 34);
  low.steps(1655, 875, 1720, 1575, 40);
  low.note("LANDING", 1694, 830, 20, 90);
  low.note("UP", 1688, 1606, 24);

  // Building lines
  p.detail([47, 104], [1668, 28], [1690, 570], [1715, 1150], [1718, 1450], [1675, 1661]);
  p.detail([70, 129], [1668, 52]);
  p.detail([47, 104], [36, 500], [40, 900], [66, 1566], [95, 1966], [92, 2766], [97, 3326], [900, 3354], [1630, 3358]);
  p.detail([70, 129], [64, 500], [70, 900], [92, 1566], [120, 1966], [118, 2766], [123, 3300], [900, 3326], [1630, 3332]);

  p.posts("post", 19, [147, 625], [340, 619], [536, 612], [733, 605], [933, 597], [1136, 588], [1339, 582], [1545, 575],
    [168, 1514], [355, 1512], [547, 1510], [738, 1508], [933, 1505], [1130, 1503], [1329, 1501], [1533, 1498]);

  // The plan prints these upside down; they are shown the right way up
  p.area("FISH", 875, 441, 90);
  p.area("MEAT", 920, 770, 78);
  p.area("FROZEN", 785, 917, 54);
  p.area("MIXED", 875, 1115, 90);
  p.area("MIXED", 845, 1585, 90);
  low.area("RTW", 1170, 668, 86);
  low.area("GROCERIES", 800, 1766, 80);
  return sheet;
}

// ── 5. Main building second floor (photo pixels from 420,20 at 1.8×) ─────────
function mainSecond(): MapSheet {
  const sheet = createSheet("main-second", "Main 2nd Floor", [0, 0, 1830, 3070], 820);
  const p = createPen(sheet, 32);

  p.band([35, 705], [108, 706], [92, 1656], [88, 2400], [75, 3060], [12, 3056], [17, 2400], [22, 1656]);
  p.band([1650, 727], [1727, 728], [1720, 1656], [1690, 2106], [1642, 2621], [1565, 2621], [1592, 2456], [1623, 2106], [1642, 1734], [1648, 1224]);

  // The walls here are not level on the plan. Rows: [left x, left y, right x, right y]
  const column = (numbers: number[], rows: [number, number, number, number][]) =>
    p.grid(numbers.map((num) => [num]), rows.map(([lx, ly, rx, ry]): Point[] => [[lx, ly], [rx, ry]]));
  column(range(740, 744), [[108, 706, 485, 712], [103, 955, 474, 962], [98, 1203, 467, 1211], [93, 1453, 465, 1461], [92, 1703, 463, 1713], [87, 1949, 463, 1959]]);
  column(range(739, 735), [[624, 715, 1000, 720], [621, 963, 993, 968], [617, 1212, 990, 1218], [613, 1463, 982, 1468], [608, 1714, 979, 1721], [603, 1963, 975, 1970]]);
  column(range(729, 732), [[1000, 720, 1255, 722], [1000, 842, 1253, 845], [993, 1217, 1245, 1220], [987, 1593, 1238, 1597], [975, 1971, 1230, 1978]]);
  column(range(718, 728), [
    [1395, 724, 1650, 727], [1395, 848, 1648, 849], [1395, 971, 1646, 973], [1394, 1096, 1646, 1099], [1392, 1221, 1646, 1224], [1391, 1347, 1646, 1351],
    [1390, 1473, 1646, 1478], [1390, 1600, 1645, 1606], [1390, 1728, 1640, 1734], [1385, 1857, 1633, 1861], [1377, 1981, 1627, 1986], [1368, 2099, 1620, 2106],
  ]);
  p.grid([[734, 733]], [[[603, 1965], [848, 1972], [1101, 1976]], [[592, 2317], [838, 2321], [1086, 2329]]]);
  p.grid([range(745, 748)], [
    [[348, 2422], [590, 2425], [832, 2433], [1073, 2440], [1322, 2446]],
    [[345, 2771], [584, 2778], [825, 2786], [1066, 2791], [1310, 2799]],
  ]);
  p.stall(750, [[345, 2771], [825, 2786], [826, 2982], [336, 2969]]);
  p.stall(749, [[825, 2786], [1310, 2799], [1319, 2993], [826, 2982]]);
  p.wall([345, 2771], [336, 2969], [826, 2982], [1319, 2993], [1310, 2799]);
  p.wall([825, 2786], [826, 2982]);

  // Open area at the top, with its stairs
  p.wall([108, 706], [128, 15], [1640, 36], [1650, 727]);
  p.wall([125, 130], [340, 135], [330, 560], [112, 555], [125, 130]);
  p.detail([235, 132], [232, 350]);
  p.steps(238, 135, 336, 345, 11);
  p.steps(124, 275, 226, 345, 4);
  p.note("DN", 178, 240, 24);
  p.posts("post", 21, [556, 143], [773, 143], [989, 145], [1208, 146], [1427, 147],
    [552, 352], [771, 352], [987, 354], [1207, 356], [1428, 357],
    [548, 565], [767, 565], [986, 566], [1206, 568], [1428, 570],
    [125, 137], [340, 140], [118, 346], [335, 348], [113, 555], [330, 560], [1644, 152], [1648, 358], [1649, 572]);

  // Two lower stairs
  p.wall([147, 2302], [143, 2074], [462, 2081], [458, 2308]);
  p.steps(148, 2161, 458, 2301, 8);
  p.detail([222, 2301], [222, 2113], [381, 2116], [381, 2330]);
  p.note("DN", 222, 2346, 24);
  p.wall([1220, 2328], [1235, 2101], [1620, 2108]);
  p.wall([1562, 2112], [1540, 2338]);
  p.steps(1228, 2191, 1548, 2336, 8);
  p.detail([1300, 2360], [1315, 2140], [1479, 2144], [1460, 2360]);
  p.note("DN", 1455, 2378, 24);

  // Outer lines and the ramp
  p.detail([108, 706], [92, 1656], [88, 1956], [95, 2556], [75, 3060]);
  p.detail([1650, 727], [1648, 1224], [1642, 1734], [1623, 2106], [1592, 2456], [1563, 2621], [1565, 3060]);
  p.detail([1560, 2621], [1810, 2624], [1822, 3060]);
  p.detail([1627, 2741], [1627, 2679], [1748, 2679], [1748, 2741]);
  p.wall([1688, 2738], [1700, 3060]);
  p.steps(1596, 2741, 1672, 3056, 16);
  p.steps(1718, 2741, 1805, 3056, 16);

  p.area("FOOD COURT", 521, 1668, 80, 90);
  p.area("FOOD COURT", 1319, 1668, 80, 90);
  p.area("OFFICE/", 1032, 1424, 80, 90);
  p.area("CANTEEN", 927, 1416, 80, 90);
  return sheet;
}

// Same order as the pages of the document
export const MAP_SHEETS: MapSheet[] = [annexGround(), annexSecond(), mixedSection(), mainGround(), mainSecond()];
