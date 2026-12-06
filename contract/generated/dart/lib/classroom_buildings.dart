// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

library;

class ClassroomBuildings {
  const ClassroomBuildings({
    this.zone,
    this.term,
    this.items,
  });

  /// 楼栋列表所属区域标识（如校区、教学区、楼群）；缺失表示未按区域筛选或学校不划分区域。
  final String? zone;
  /// 楼栋列表所属学期标识；缺失表示未按学期筛选或来源未提供。
  final String? term;
  /// 可用于空教室查询的教学楼列表；无可用楼栋时可为空数组。
  final List<ClassroomBuildingsItems>? items;
}

class ClassroomBuildingsItems {
  const ClassroomBuildingsItems({
    this.zone,
    this.zoneLabel,
    required this.building,
    this.buildingId,
    this.roomCount,
  });

  /// 教学楼所属区域代码或标识（如校区、教学区）；无分区学校或来源未提供时省略。
  final String? zone;
  /// 教学楼所属区域的展示名称（如「南校区」「东区」）；缺失时回退至 zone，均缺失表示不划分区域。
  final String? zoneLabel;
  /// 教学楼展示名；禁止空串；未知填 "-"
  final String building;
  /// 教学楼在校内系统中的标识或代码；缺失表示来源未提供。
  final String? buildingId;
  /// 教学楼内教室数量，单位为间；缺失表示来源未提供。
  final int? roomCount;
}
