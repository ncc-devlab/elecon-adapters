// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

export interface ParamsClassroomBuildings {
  /** 区域筛选标识（如校区、教学区或分区 code；可选） */
  zone?: string;
  /** 学期（可选；多数校与学期无关） */
  term?: string;
}
