// DO NOT EDIT —— 由 tools/src/codegen 从 contract/surfaces.json 生成；
// 改动请改该契约文件并重跑 `npm run codegen -w tools`。

export type ResizableScriptCardType = "notice" | "schedule" | "grades" | "library";
export type FixedScriptCardType = "card" | "exam" | "classroom" | "energy" | "climate" | "generic" | "directory" | "faculty";
export type ScriptCardType = ResizableScriptCardType | FixedScriptCardType;
export type ScriptNativePageTemplate = "notice" | "schedule" | "grades" | "card" | "library" | "exam" | "classroom" | "energy" | "climate" | "generic" | "directory" | "faculty" | "forum" | "messages";
export type ScriptPageTemplate = ScriptNativePageTemplate | "package";
