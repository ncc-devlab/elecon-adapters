/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Verified from the E-Hall classroom.buildings result on 2026-11-01.
// Public building names/codes only. Refresh through a reviewed script update.
const entries = [
  {
    building: "广研院",
    buildingId: "G",
    zone: "N",
  },
  {
    building: "阶梯教室",
    buildingId: "L",
    zone: "N",
  },
  {
    building: "西大楼",
    buildingId: "X",
    zone: "N",
  },
  {
    building: "东",
    buildingId: "东大楼",
    zone: "N",
  },
  {
    building: "北校区主楼",
    buildingId: "主楼II区-111",
    zone: "N",
  },
  {
    building: "北校区体育馆",
    buildingId: "北校区体育馆",
    zone: "N",
  },
  {
    building: "北图",
    buildingId: "北校区图书馆",
    zone: "N",
  },
  {
    building: "北行政",
    buildingId: "北校区行政楼",
    zone: "N",
  },
  {
    building: "计算中心",
    buildingId: "计算中心",
    zone: "N",
  },
  {
    building: "A教学楼",
    buildingId: "A",
    zone: "S",
  },
  {
    building: "B教学楼",
    buildingId: "B",
    zone: "S",
  },
  {
    building: "C教学楼",
    buildingId: "C",
    zone: "S",
  },
  {
    building: "D教学楼",
    buildingId: "D",
    zone: "S",
  },
  {
    building: "E教学楼I区",
    buildingId: "EI",
    zone: "S",
  },
  {
    building: "E教学楼II区",
    buildingId: "EII",
    zone: "S",
  },
  {
    building: "E教学楼III区",
    buildingId: "EIII",
    zone: "S",
  },
  {
    building: "F教学楼",
    buildingId: "F",
    zone: "S",
  },
  {
    building: "G教学楼",
    buildingId: "G教学楼",
    zone: "S",
  },
  {
    building: "信远教学楼I区",
    buildingId: "信远I",
    zone: "S",
  },
  {
    building: "信远教学楼II区",
    buildingId: "信远II",
    zone: "S",
  },
  {
    building: "丁香1号书院",
    buildingId: "11#",
    zone: "S",
  },
  {
    building: "丁香2号书院12#",
    buildingId: "丁香2号书院12#",
    zone: "S",
  },
  {
    building: "海棠八号书院",
    buildingId: "海棠八号书院",
    zone: "S",
  },
  {
    building: "海棠九号书院",
    buildingId: "海棠九号书院",
    zone: "S",
  },
  {
    building: "体育场",
    buildingId: "体育场",
    zone: "S",
  },
  {
    building: "艺教中心",
    buildingId: "艺教中心",
    zone: "S",
  },
  {
    building: "工训中心",
    buildingId: "工训中心",
    zone: "S",
  },
  {
    building: "行政辅楼",
    buildingId: "行政辅楼",
    zone: "S",
  },
  {
    building: "大学生活动中心",
    buildingId: "大活",
    zone: "S",
  },
  {
    building: "图书馆",
    buildingId: "图书馆",
    zone: "S",
  },
  {
    building: "实验室（排课）",
    buildingId: "实验室",
    zone: "S",
  },
  {
    building: "网安大楼",
    buildingId: "W",
    zone: "S",
  },
  {
    building: "丁香宿舍楼",
    buildingId: "丁香宿舍楼",
    zone: "S",
  },
  {
    building: "国工",
    buildingId: "国家工程中心",
    zone: "S",
  },
  {
    building: "海棠宿舍楼",
    buildingId: "海棠宿舍楼",
    zone: "S",
  },
  {
    building: "竹园宿舍楼",
    buildingId: "竹园宿舍楼",
    zone: "S",
  },
];

export function classroomDirectory() {
  return entries.map((item) => ({ ...item }));
}
