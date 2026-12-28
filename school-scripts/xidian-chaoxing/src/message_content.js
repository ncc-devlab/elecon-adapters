/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { activityWebRef, safeOfficialUrl } from "./message_web.js";
import { decode, one, str } from "./protobuf.js";

const bounded = (value, limit) => (typeof value === "string" ? value.trim().slice(0, limit) : "");
const cleanLabel = (value) => {
  const text = bounded(value, 32)
    .replace(/\p{Cc}+/gu, " ")
    .trim();
  return text || undefined;
};

function safeJson(raw, { quoteAid = false } = {}) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 65536) return null;
  try {
    const prepared = quoteAid ? raw.replace(/("aid"\s*:\s*)([0-9]+)(?=\s*[,}])/g, '$1"$2"') : raw;
    const parsed = JSON.parse(prepared);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function extensions(body) {
  const result = new Map();
  for (const raw of body.get(5) ?? []) {
    const kv = decode(raw);
    const key = str(kv, 1);
    if (!key) continue;
    const textVal = str(kv, 6);
    if (textVal) {
      result.set(key, textVal);
    } else {
      const numVal = one(kv, 3) ?? one(kv, 4) ?? one(kv, 5);
      if (numVal !== undefined) result.set(key, String(numVal));
    }
  }
  return result;
}

function formatSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${Math.trunc(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatEpoch(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 8640000000000000) return "";
  try {
    return new Date(n).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  } catch {
    return "";
  }
}

function buildCommandItem({
  category,
  label,
  title,
  text,
  subtitle = "",
  body = "",
  fields = [],
  officialUrl = null,
  note = "",
  history = false,
  messageId = null,
  webRef = null,
}) {
  const commandLabel = cleanLabel(label);
  const resolvedRef = webRef ?? (history && messageId ? `cmd:${category}:${messageId}` : null);
  const detail = {
    category,
    categoryLabel: commandLabel ?? "指令消息",
    title: bounded(title || text || commandLabel || "指令消息", 160),
    ...(subtitle ? { subtitle: bounded(subtitle, 160) } : {}),
    ...(body ? { body: bounded(body, 2000) } : {}),
    fields: fields
      .filter((row) => row?.label && row.value)
      .slice(0, 12)
      .map((row) => ({ label: bounded(String(row.label), 40), value: bounded(String(row.value), 300) })),
    ...(officialUrl ? { officialUrl } : {}),
    ...(note ? { note: bounded(note, 300) } : {}),
  };
  return {
    kind: "command",
    text: bounded(text || title || `[${commandLabel ?? "指令消息"}]`, 8000) || "[指令消息]",
    ...(commandLabel ? { commandLabel } : {}),
    ...(resolvedRef ? { webRef: resolvedRef } : {}),
    ...(history ? { _commandDetail: detail } : {}),
  };
}

function parseCmdAction(action, ext, { history, messageId }) {
  if (!action) return { kind: "command", text: "[指令消息]" };
  const data = safeJson(ext.get("data"));
  switch (action) {
    case "silentTalk": {
      const silent = ext.get("silent");
      const status = silent === "1" ? "已开启全员禁言" : silent === "0" ? "已解除全员禁言" : "群禁言状态变更";
      return buildCommandItem({
        category: "silent_talk",
        label: "群禁言",
        title: status,
        text: status,
        fields: [{ label: "当前状态", value: status }],
        history,
        messageId,
      });
    }
    case "CMD_MESSAGE_HINT": {
      const hint = bounded(ext.get("hint"), 400) || "收到群提示";
      return buildCommandItem({
        category: "hint",
        label: "群提示",
        title: "群提示",
        text: hint,
        body: hint,
        history,
        messageId,
      });
    }
    case "CMD_MESSAGE_TIP":
    case "CMD_MESSAGE_HINT_NEW": {
      const tip = bounded(data?.tip || data?.msg || data?.msgTip || data?.description || data?.reason, 400);
      const summary = tip || (action === "CMD_MESSAGE_TIP" ? "收到系统提示" : "收到群提示");
      return buildCommandItem({
        category: action === "CMD_MESSAGE_TIP" ? "tip" : "hint",
        label: action === "CMD_MESSAGE_TIP" ? "系统提示" : "群提示",
        title: action === "CMD_MESSAGE_TIP" ? "系统提示" : "群提示",
        text: summary,
        body: tip,
        history,
        messageId,
      });
    }
    case "CMD_GROUP_CHAT_INVITATION": {
      const dept = bounded(data?.deptName, 120);
      const msg = bounded(data?.msg, 300) || (dept ? `来自 ${dept} 的入群邀请` : "收到群聊邀请");
      return buildCommandItem({
        category: "invitation",
        label: "入群邀请",
        title: "入群邀请",
        text: msg,
        fields: dept ? [{ label: "来源组织", value: dept }] : [],
        body: msg,
        history,
        messageId,
      });
    }
    case "CMD_ENTER_INTO_COURSE":
    case "CMD_EXIT_COURSE": {
      // Official payload spells `defalutName`.
      const name = bounded(ext.get("defalutName") || ext.get("defaultName"), 80);
      const entering = action === "CMD_ENTER_INTO_COURSE";
      const text = name
        ? `${name} ${entering ? "进入了课堂" : "退出了课堂"}`
        : entering
          ? "成员进入了课堂"
          : "成员退出了课堂";
      return buildCommandItem({
        category: "classroom_event",
        label: "课堂动态",
        title: text,
        text,
        history,
        messageId,
      });
    }
    case "redPacketReceive": {
      const receiver = bounded(data?.receiveName, 80);
      const over = data?.receiveOver === true || data?.receiveOver === 1;
      const text = receiver ? `${receiver} 领取了红包${over ? "（已领完）" : ""}` : "红包领取动态";
      return buildCommandItem({
        category: "red_packet",
        label: "红包动态",
        title: text,
        text,
        history,
        messageId,
      });
    }
    case "CMD_GROUP_CHAT_SHOW_READ": {
      const showRead = ext.get("showRead");
      const state = showRead === "1" ? "已开启群消息已读显示" : "已关闭群消息已读显示";
      return buildCommandItem({
        category: "group_setting",
        label: "已读设置",
        title: state,
        text: state,
        history,
        messageId,
      });
    }
    case "CMD_WEB_BROWSER": {
      const params = safeJson(ext.get("content"));
      const officialUrl = safeOfficialUrl(params?.url);
      const title = bounded(params?.title, 120) || "网页指令";
      return buildCommandItem({
        category: "web_browser",
        label: "网页指令",
        title,
        text: title,
        officialUrl,
        note: officialUrl
          ? "出于安全边界，未自动打开该网页或提交表单参数；如需查看可手动点击下方按钮打开。"
          : "该网页指令不包含受信任的学校/学习通 HTTPS 链接，已仅作只读记录展示。",
        history,
        messageId,
      });
    }
    case "CMD_APP_ALERT": {
      const alertData = safeJson(ext.get("alertData"));
      const title = bounded(alertData?.alert?.title, 120) || "应用提醒";
      const body = bounded(alertData?.alert?.msg, 1000);
      const officialUrl = safeOfficialUrl(alertData?.data?.url);
      return buildCommandItem({
        category: "app_alert",
        label: "应用提醒",
        title,
        text: body ? `${title}\n${body.slice(0, 160)}` : title,
        body,
        officialUrl,
        note: "此提醒为只读展示，不会自动发送确认回执。",
        history,
        messageId,
      });
    }
    case "CMD_MESSAGE_UPDATE_GROUP_NOTICE":
    case "CMD_MESSAGE_DELETE_GROUP_NOTICE": {
      const deleted = action === "CMD_MESSAGE_DELETE_GROUP_NOTICE";
      const att = safeJson(ext.get("attachment"))?.att_web;
      const title = deleted ? "群公告已删除" : bounded(att?.title || att?.realTitle, 120) || "群公告已更新";
      const body = deleted ? "" : bounded(att?.content, 1200);
      return buildCommandItem({
        category: "group_notice",
        label: "群公告",
        title,
        text: body ? `${title}\n${body.slice(0, 160)}` : title,
        body,
        history,
        messageId,
      });
    }
    case "CMD_OPEN_CHAT": {
      const info = safeJson(ext.get("chatCourseInfo"));
      const courseName = bounded(info?.coursename || info?.courseName, 120);
      const text = courseName ? `课程群入口：${courseName}` : "会话跳转指令";
      return buildCommandItem({
        category: "open_chat",
        label: "课程群",
        title: text,
        text,
        history,
        messageId,
      });
    }
    case "CMD_COURSE_CHAT_FEEDBACK":
      return buildCommandItem({
        category: "feedback",
        label: "课堂反馈",
        title: "课堂聊天反馈入口",
        text: "课堂聊天反馈入口",
        history,
        messageId,
      });
    case "CMD_SCREEN_CAST":
    case "CMD_STOP_SHARE_TEACHER_SCREEN":
    case "CMD_MEET_RTC_STU_SCREEN":
    case "CMD_MEET_RTC_TEA_SCREEN":
      return buildCommandItem({
        category: "screen_cast",
        label: "课堂投屏",
        title: action === "CMD_STOP_SHARE_TEACHER_SCREEN" ? "教师已停止屏幕共享" : "课堂投屏 / 屏幕共享控制",
        text: action === "CMD_STOP_SHARE_TEACHER_SCREEN" ? "教师已停止屏幕共享" : "课堂投屏 / 屏幕共享控制",
        note: "投屏与实时屏幕共享依赖学习通官方客户端原生模块。",
        history,
        messageId,
      });
    case "CMD_EXAM_LIVE_STREAMER":
    case "CMD_EXAM_LIVE_CONTROL":
    case "CMD_EXAM_SCREEN_CAPTURE":
    case "CMD_EXAM_VOICE_CALL_FROM_INVIGILATION":
    case "CMD_EXAM_VOICE_CALL_END":
      return buildCommandItem({
        category: "exam_control",
        label: "考试监考",
        title: "考试监考控制指令",
        text: "考试监考控制指令",
        note: "考试直播、语音监考与防切屏能力仅在官方客户端内支持。",
        history,
        messageId,
      });
    case "rtcCall":
    case "CMD_CALL_END_REASON_BUSY":
    case "CMD_CALL_END_REASON_OTHER_APP":
    case "CMD_CALL_END_DISCONNECT": {
      const labelMap = {
        CMD_CALL_END_REASON_BUSY: "忙线未接听",
        CMD_CALL_END_REASON_OTHER_APP: "对方通话被其他应用中断",
        CMD_CALL_END_DISCONNECT: "通话已结束或取消",
      };
      const title = labelMap[action] ?? "音视频通话呼叫";
      return buildCommandItem({
        category: "call",
        label: "音视频通话",
        title,
        text: title,
        note: "实时音视频通话依赖官方客户端原生 SDK。",
        history,
        messageId,
      });
    }
    case "CMD_GROUP_MSG_READ":
    case "CMD_READ_ACK":
    case "CMD_CHECK_MESSAGE_READ_ACK":
    case "CMD_CHECK_MESSAGE_READ_ACK_REPLY":
      return buildCommandItem({
        category: "read_ack",
        label: "已读同步",
        title: "已读回执同步",
        text: "已读回执同步",
        history,
        messageId,
      });
    case "CMD_LOGOUT_USER":
      return buildCommandItem({
        category: "session_notice",
        label: "会话通知",
        title: "收到账号下线通知",
        text: "收到账号下线通知",
        history,
        messageId,
      });
    case "CMD_CHAT_CREATE":
    case "CMD_JOIN_CHAT_GROUP":
      return buildCommandItem({
        category: "group_event",
        label: "群通知",
        title: action === "CMD_CHAT_CREATE" ? "会话已创建" : "成员加入群聊",
        text: action === "CMD_CHAT_CREATE" ? "会话已创建" : "成员加入群聊",
        history,
        messageId,
      });
    default:
      // Unknown wire actions stay opaque and never echo raw action strings.
      return { kind: "command", text: "[指令消息]" };
  }
}

function parseAttachmentCommand(attachment, chunks, { history, messageId }) {
  if (!attachment || typeof attachment !== "object" || Array.isArray(attachment)) return null;
  const attType = Number(attachment.attachmentType);
  const signRef = history ? activityWebRef(attachment) : null;

  // 1. attachmentType=15 / att_chat_course (sign-in, sign-out, classroom activities, live)
  if (attachment.att_chat_course && typeof attachment.att_chat_course === "object") {
    const c = attachment.att_chat_course;
    const isCheckout = [74, "74"].includes(c.atype);
    const isSign = Boolean(signRef) || [2, 74, "2", "74"].includes(c.atype);
    const isLive = Number(c.type) === 4 || Boolean(c.description?.liveId);
    const atypeName = bounded(c.atypeName, 32);
    const bracketTag =
      !atypeName && !isSign && !isLive && chunks.length === 1
        ? (/^\[([^[\]\s]{1,12})\]$/.exec(chunks[0])?.[1] ?? "")
        : "";
    const label = isCheckout
      ? "下课签退"
      : atypeName || (isSign ? "课堂签到" : isLive ? "课堂直播" : bracketTag || "课堂活动");
    const title = bounded(c.title || c.name || atypeName, 160) || label;
    const courseName = bounded(c.courseInfo?.coursename || c.courseInfo?.courseName, 120);
    const teacher = bounded(c.courseInfo?.teacherfactor, 80);
    const subTitle = bounded(c.subTitle, 120);
    const textParts = bracketTag ? [] : [...chunks];
    if (title && !textParts.includes(title)) textParts.push(title);
    if (courseName && !textParts.includes(courseName) && !isSign) textParts.push(courseName);
    const fields = [];
    if (courseName) fields.push({ label: "所属课程", value: courseName });
    if (teacher) fields.push({ label: "授课教师", value: teacher });
    if (atypeName) fields.push({ label: "活动类型", value: atypeName });
    if (subTitle) fields.push({ label: "时间摘要", value: subTitle });
    if (c.description?.liveId)
      fields.push({ label: "直播标识", value: String(c.description.liveId).slice(0, 64) });
    return buildCommandItem({
      category: isSign ? "sign" : isLive ? "live" : "activity",
      label,
      title,
      subtitle: subTitle,
      text: textParts.join("\n") || title,
      fields,
      officialUrl: signRef ? null : safeOfficialUrl(c.url || c.pcUrl),
      history,
      messageId,
      webRef: signRef,
    });
  }

  // 2. attachmentType=8 / att_notice (notices, homework, approvals)
  if (attachment.att_notice && typeof attachment.att_notice === "object") {
    const n = attachment.att_notice;
    const isHomework = n.tag === "homework";
    const isTopic = n.tag === "topicDiscuss";
    const sourceType = Number(n.sourceType);
    const isApproval = [4000, 4001, 4002].includes(sourceType);
    const label = isHomework
      ? "作业"
      : isTopic
        ? "话题讨论"
        : isApproval
          ? "审批通知"
          : sourceType === 1000
            ? "站内信"
            : "通知";
    const title = bounded(n.title || n.name, 160) || label;
    const content = bounded(n.content, 2000);
    const time = formatEpoch(n.insertTime || n.sendTime);
    const textParts = [...chunks];
    if (title && !textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: isHomework ? "homework" : isTopic ? "topic" : isApproval ? "approval" : "notice",
      label,
      title,
      subtitle: time,
      text: textParts.join("\n") || title,
      body: content,
      fields: time ? [{ label: "发布时间", value: time }] : [],
      officialUrl: safeOfficialUrl(n.shareUrl || n.url),
      history,
      messageId,
    });
  }

  // 3. attachmentType=34 / att_course_ceyan (quizzes)
  if (attachment.att_course_ceyan && typeof attachment.att_course_ceyan === "object") {
    const q = attachment.att_course_ceyan;
    const title = bounded(q.title || q.name, 160) || "随堂测验";
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "quiz",
      label: "随堂测验",
      title,
      text: textParts.join("\n"),
      officialUrl: safeOfficialUrl(q.url),
      history,
      messageId,
    });
  }

  // 4. attachmentType=1 / att_topic (topics / discussions)
  if (attachment.att_topic && typeof attachment.att_topic === "object") {
    const t = attachment.att_topic;
    const groupName = bounded(t.att_group?.name, 120);
    const title = bounded(t.title || t.content, 160) || "话题讨论";
    const body = bounded(t.content, 2000);
    const subTitle = bounded(t.subTitle, 120);
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    const fields = [];
    if (groupName) fields.push({ label: "所属讨论区", value: groupName });
    if (subTitle) fields.push({ label: "发布时间", value: subTitle });
    return buildCommandItem({
      category: "topic",
      label: "话题讨论",
      title,
      subtitle: subTitle,
      text: textParts.join("\n"),
      body: body && body !== title ? body : "",
      fields,
      officialUrl: safeOfficialUrl(t.url || t.pcUrl),
      history,
      messageId,
    });
  }

  // 5. attachmentType=25 / att_web (group announcements, shared web pages, chat records)
  if (attachment.att_web && typeof attachment.att_web === "object") {
    const w = attachment.att_web;
    const webType = Number(w.type);
    const isAnnouncement = webType === 1;
    const isChatRecord = webType === 2;
    const label = isAnnouncement ? "群公告" : isChatRecord ? "聊天记录" : "网页卡片";
    const title = w.delete ? "群公告已删除" : bounded(w.realTitle || w.title, 160) || label;
    const body = w.delete ? "" : bounded(w.content, 2000);
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: isAnnouncement ? "group_notice" : "web",
      label,
      title,
      text: textParts.join("\n"),
      body,
      officialUrl: w.delete ? null : safeOfficialUrl(w.url),
      history,
      messageId,
    });
  }

  // 6. attachmentType=30 / att_mission (tasks / missions)
  if (attachment.att_mission && typeof attachment.att_mission === "object") {
    const m = attachment.att_mission;
    const title = bounded(m.title || m.name, 160) || "任务活动";
    const body = bounded(m.content, 2000);
    const time = formatEpoch(m.createTime);
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "mission",
      label: "任务活动",
      title,
      subtitle: time,
      text: textParts.join("\n"),
      body,
      fields: time ? [{ label: "创建时间", value: time }] : [],
      officialUrl: safeOfficialUrl(m.shareUrl || m.url),
      history,
      messageId,
    });
  }

  // 7. attachmentType=18 / att_clouddisk (official lowercase) & att_cloudDisk (compat) & att_cloudFolder
  const cloudFile = attachment.att_clouddisk ?? attachment.att_cloudDisk ?? attachment.att_cloudFolder;
  if (cloudFile && typeof cloudFile === "object") {
    const isFolder = Boolean(attachment.att_cloudFolder) || attType === 38;
    const label = isFolder ? "云盘文件夹" : "云盘文件";
    const title = bounded(cloudFile.name || cloudFile.title || cloudFile.fileName, 160) || label;
    const size = formatSize(cloudFile.size);
    const suffix = bounded(cloudFile.suffix || cloudFile.fileType, 24);
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    const fields = [];
    if (size) fields.push({ label: "文件大小", value: size });
    if (suffix) fields.push({ label: "文件类型", value: suffix });
    return buildCommandItem({
      category: "file",
      label,
      title,
      text: textParts.join("\n"),
      fields,
      officialUrl: safeOfficialUrl(cloudFile.url),
      history,
      messageId,
    });
  }

  // 8. attachmentType=45 / att_schedule (to-do / schedule reminders)
  if (attachment.att_schedule && typeof attachment.att_schedule === "object") {
    const s = attachment.att_schedule;
    const title = bounded(s.title, 160) || "待办事项";
    const body = bounded(s.content, 1600);
    const happen = formatEpoch(s.happentime);
    const remind = formatEpoch(s.remindtime);
    const fields = [];
    if (happen) fields.push({ label: "日程时间", value: happen });
    if (remind) fields.push({ label: "提醒时间", value: remind });
    if (s.donestate !== undefined)
      fields.push({ label: "完成状态", value: Number(s.donestate) === 1 ? "已完成" : "未完成" });
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "schedule",
      label: "待办事项",
      title,
      text: textParts.join("\n"),
      body,
      fields,
      history,
      messageId,
    });
  }

  // 9. attachmentType=53 / att_course_discuss & 54 / att_course_video & 29/51 videos
  if (attachment.att_course_discuss && typeof attachment.att_course_discuss === "object") {
    const d = attachment.att_course_discuss;
    const title = bounded(d.title || d.name, 160) || "课程讨论";
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "discuss",
      label: "课程讨论",
      title,
      text: textParts.join("\n"),
      body: bounded(d.content, 2000),
      officialUrl: safeOfficialUrl(d.url),
      history,
      messageId,
    });
  }
  const video = attachment.att_course_video ?? attachment.att_video ?? attachment.att_noteVideo;
  if (video && typeof video === "object") {
    const label = attachment.att_course_video ? "课程视频" : "视频";
    const title = bounded(video.title || video.name, 160) || label;
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "video",
      label,
      title,
      text: textParts.join("\n"),
      officialUrl: safeOfficialUrl(video.transferLink || video.url),
      history,
      messageId,
    });
  }

  // 10. Courses (17, 21, 40, 41, 44)
  const courseAtt =
    attachment.att_course ??
    attachment.att_lesson ??
    attachment.att_course_clone ??
    attachment.att_micro_course ??
    attachment.att_class_qrcode_info;
  if (courseAtt && typeof courseAtt === "object") {
    const label = attachment.att_micro_course ? "速课" : "课程";
    const title = bounded(courseAtt.title || courseAtt.name || courseAtt.courseName, 160) || label;
    const textParts = [...chunks];
    if (!textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category: "course",
      label,
      title,
      text: textParts.join("\n"),
      officialUrl: safeOfficialUrl(courseAtt.url),
      history,
      messageId,
    });
  }

  // 11. Map location (33), Meeting (36, 50), Red packet (19), Remind (27), Linker (31), ClockIn (43), Screen share (46), Notes/Subjects/Books/Folders, and legacy att_homework/att_task
  const mappedSpecs = [
    ["att_homework", "homework", "作业"],
    ["att_task", "task", "任务"],
    ["att_map_location", "location", "位置分享"],
    ["att_meeting", "meeting", "视频会议"],
    ["att_meeting_note", "meeting", "会议笔记"],
    ["att_red_packet", "red_packet", "红包"],
    ["att_remind", "remind", "提醒"],
    ["att_linker", "link", "链接"],
    ["att_note", "note", "笔记"],
    ["att_subject", "subject", "专题"],
    ["att_group", "group", "小组"],
    ["att_book", "book", "图书"],
    ["att_ClockIn", "clock_in", "打卡"],
    ["att_shareTeacherScreen", "screen_cast", "屏幕共享"],
    ["att_chat_group", "group", "群聊名片"],
    ["att_chat_message", "chat_record", "聊天记录"],
    ["att_notebook", "folder", "笔记文件夹"],
    ["att_resource", "folder", "收藏文件夹"],
    ["att_bookroom", "folder", "书房"],
    ["att_topicfolder", "folder", "话题文件夹"],
    ["att_datafolder", "folder", "小组资料"],
    ["att_noticefile", "folder", "通知文件夹"],
    ["att_createSpecialResFile", "folder", "专题文件夹"],
    ["att_appdownload", "app", "应用推荐"],
  ];
  for (const [key, category, label] of mappedSpecs) {
    const value = attachment[key];
    if (!value || typeof value !== "object") continue;
    const title = bounded(value.title || value.name || value.courseName || value.address, 160) || label;
    const body = bounded(value.content || value.description, 1600);
    const fields = [];
    if (key === "att_map_location") {
      if (value.address) fields.push({ label: "地址", value: bounded(value.address, 200) });
      if (Number.isFinite(Number(value.latitude)) && Number.isFinite(Number(value.longitude))) {
        fields.push({
          label: "坐标",
          value: `${Number(value.latitude).toFixed(5)}, ${Number(value.longitude).toFixed(5)}`,
        });
      }
    }
    const textParts = [...chunks];
    if (title && !textParts.includes(title)) textParts.push(title);
    return buildCommandItem({
      category,
      label,
      title,
      text: textParts.join("\n") || title,
      body,
      fields,
      officialUrl: safeOfficialUrl(value.url || value.shareUrl),
      history,
      messageId,
    });
  }

  // Fallback for unknown attachmentType objects with a readable label
  if (Number.isInteger(attType) && attType > 0) {
    const text = chunks.join("\n").slice(0, 8000) || "[富媒体卡片]";
    return buildCommandItem({
      category: "attachment",
      label: "富媒体卡片",
      title: text.slice(0, 120),
      text,
      fields: [{ label: "附件类型", value: String(attType) }],
      history,
      messageId,
    });
  }

  return null;
}

export function messageContent(body, { history = false, messageId = null } = {}) {
  const content = (body.get(4) ?? []).map(decode);
  const ext = extensions(body);

  // 1. Easemob CMD messages (content.type = 6): identified safely, never auto-executed.
  const commands = content.filter((c) => one(c, 1, 0n) === 6n);
  if (commands.length) {
    if (history && commands.some((c) => str(c, 10) === "REVOKE_FLAG")) {
      const ids = (body.get(5) ?? []).map(decode).filter((entry) => str(entry, 1) === "msgId");
      const target = ids.length === 1 && one(ids[0], 2) === 7n ? str(ids[0], 6) : null;
      if (/^[1-9][0-9]{0,39}$/.test(target ?? "")) return { recalled: target };
    }
    const action = commands.map((c) => str(c, 10)).find(Boolean) ?? "";
    return parseCmdAction(action, ext, { history, messageId });
  }

  const kinds = ["text", "image", "video", "location", "voice", "file"];
  const kind = kinds[Number(one(content[0] ?? new Map(), 1, 0n))] || "unknown";
  const chunks = content.map((c) => str(c, 2) || str(c, 23) || str(c, 6)).filter(Boolean);

  // 2. Local system tip attached in ext.chatMessageTip (read-only).
  const tip = safeJson(ext.get("chatMessageTip"));
  if (tip && !ext.has("attachment")) {
    const tipText = bounded(tip.tip || tip.msg || tip.description || tip.reason, 400);
    if (tipText) {
      return buildCommandItem({
        category: "tip",
        label: "系统提示",
        title: "系统提示",
        text: tipText,
        body: tipText,
        history,
        messageId,
      });
    }
  }

  // 3. Rich attachment cards (ext.attachment JSON) → unified command bubble + WebView detail.
  const attachment = safeJson(ext.get("attachment"), { quoteAid: true });
  if (attachment) {
    const commandItem = parseAttachmentCommand(attachment, chunks, { history, messageId });
    if (commandItem) return commandItem;
  }

  const fallback = {
    text: "[非文本消息]",
    image: "[图片]",
    video: "[视频]",
    voice: "[语音]",
    location: "[位置]",
    file: "[文件]",
    unknown: "[非文本消息]",
  };
  return {
    text: chunks.join("\n").slice(0, 8000) || fallback[kind],
    kind,
  };
}
