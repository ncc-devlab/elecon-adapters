/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Runs in the official main document. Keep it self-contained for browser.interact.
export function showLocationPreview(activity, saved) {
  if (
    location.origin !== "https://mobilelearn.chaoxing.com" ||
    location.pathname !== "/newsign/preSign" ||
    new URLSearchParams(location.search).get("activePrimaryId") !== activity
  )
    return;
  const original = document.getElementById("dituContent");
  if (
    !original ||
    original.childElementCount ||
    !original.offsetHeight ||
    document.getElementById("elecon-location-preview")
  )
    return;

  const panel = document.createElement("section");
  panel.id = "elecon-location-preview";
  panel.style.cssText =
    "position:relative;background:white;color:#222;font:15px/1.5 sans-serif;padding:8px;box-sizing:border-box";
  const append = (tag, text) => {
    const element = document.createElement(tag);
    element.textContent = text;
    panel.append(element);
    return element;
  };
  append("strong", "地点预览与保存");
  const message = append(
    "p",
    "点地图标记地点并保存后，将同步到「学习通签到」的常用地点列表，位置签到时可直接使用。",
  );
  const canvas = append("div", "");
  canvas.style.cssText = "width:100%;height:clamp(140px,30vh,320px)";
  const coords = append("output", "");
  coords.style.display = "block";
  const label = append("input", "");
  label.type = "text";
  label.placeholder = "地点名称";
  label.setAttribute("aria-label", "地点名称");
  label.maxLength = 60;
  const save = append("button", "保存到常用地点并关闭");
  save.type = "button";
  save.disabled = true;
  const forget = append("button", "删除地点并关闭");
  forget.type = "button";
  forget.hidden = !saved;
  append("small", "保存到签到常用地点，下次可直接在签到页选用。");
  // Keep the school's map node intact if its native callback arrives later.
  original.before(panel);
  const observer = new MutationObserver(() => {
    if (original.childElementCount) {
      panel.remove();
      observer.disconnect();
    }
  });
  observer.observe(original, { childList: true });
  let selected;
  function select(point) {
    selected = { longitude: point.lng, latitude: point.lat };
    coords.textContent = "百度坐标 " + point.lng.toFixed(5) + ", " + point.lat.toFixed(5);
    save.disabled = false;
  }
  save.onclick = () => {
    if (selected && label.value.trim())
      panel.dataset.result = JSON.stringify({ ...selected, label: label.value.trim() });
    else label.focus();
  };
  forget.onclick = () => {
    panel.dataset.result = JSON.stringify("delete");
  };
  if (saved) {
    label.value = saved.label;
    select({ lng: saved.longitude, lat: saved.latitude });
  }
  try {
    const map = new BMap.Map(canvas);
    const center = new BMap.Point(saved?.longitude ?? 108.84, saved?.latitude ?? 34.13);
    map.centerAndZoom(center, 16);
    let marker;
    const mark = (point) => {
      if (marker) marker.setPosition(point);
      else {
        marker = new BMap.Marker(point);
        map.addOverlay(marker);
      }
    };
    if (saved) mark(center);
    map.addEventListener("click", (event) => {
      select(event.point);
      mark(event.point);
    });
    let loaded = false;
    map.addEventListener("tilesloaded", () => {
      loaded = true;
    });
    setTimeout(() => {
      if (!loaded && panel.isConnected)
        message.textContent = "地图瓦片未加载完成。可重新打开网页或使用学习通查看。";
    }, 8000);
  } catch {
    canvas.hidden = true;
    message.textContent = "地图服务未能启动，请在学习通查看。";
  }
}

export function readLocationChoice(activity) {
  if (
    location.origin !== "https://mobilelearn.chaoxing.com" ||
    location.pathname !== "/newsign/preSign" ||
    new URLSearchParams(location.search).get("activePrimaryId") !== activity
  )
    return null;
  const raw = document.getElementById("elecon-location-preview")?.dataset.result;
  return raw ? { done: true, value: JSON.parse(raw) } : null;
}

export function validPlace(value) {
  return (
    value &&
    typeof value.label === "string" &&
    value.label.trim().length > 0 &&
    value.label.length <= 60 &&
    Number.isFinite(value.latitude) &&
    Math.abs(value.latitude) <= 90 &&
    Number.isFinite(value.longitude) &&
    Math.abs(value.longitude) <= 180
  );
}
