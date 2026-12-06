// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

library;

class ParamsClassroomPrefetch {
  const ParamsClassroomPrefetch({
    required this.target,
    required this.seed,
    required this.todayDate,
    required this.days,
  });

  /// 已启用预取的同包只读能力；本版本仅支持空教室。
  final String target;
  /// 同来源最近正常显示查询；不传整份结果或其他来源数据，脚本须验证其业务范围。
  final ParamsClassroomPrefetchSeed seed;
  /// 宿主按seed.timeZone计算的学校今日，YYYY-MM-DD；种子必须在今日至未来三日内。
  final String todayDate;
  /// 用户明确启用的种子后续日数；候选最多此数量，且仍受学校今日加三日上限约束。
  final int days;
}

class ParamsClassroomPrefetchSeed {
  const ParamsClassroomPrefetchSeed({
    required this.params,
    required this.date,
    required this.timeZone,
  });

  /// 种子查询的完整JSON参数；核心不解释学校自定义字段。
  final Map<String, Object?> params;
  /// 种子结果明确返回的学校当地日历日，YYYY-MM-DD。
  final String date;
  /// 种子结果明确声明的IANA学校时区；宿主不使用设备时区推断。
  final String timeZone;
}
