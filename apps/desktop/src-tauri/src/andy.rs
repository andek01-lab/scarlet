//! Andy's consent stays in the native process. The renderer never receives a reusable grant.
use crate::{engine::EngineStatus, host::api::Api, AppState};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{State, WebviewWindow};
use crate::prompts::{confirm, english};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Plan {
    project_id: String,
    branch: String,
    branch_id: Option<String>,
    from_version: String,
    duration: f64,
    ops: Vec<Operation>,
}

#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
enum Operation {
    #[serde(rename = "rippleDelete")]
    Cut { start: f64, end: f64 },
    #[serde(rename = "addMarker")]
    Mark { marker: Marker },
    #[serde(rename = "insertBroll")]
    Broll { id: String, #[serde(rename = "mediaId")] media: String,
        #[serde(rename = "sourceTime")] source: f64, start: f64, end: f64 },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Marker {
    id: String,
    time: f64,
    text: String,
    kind: String,
    resolved: bool,
}

fn id(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn visible(text: &str) -> bool {
    !text.trim().is_empty() && !text.chars().any(|c| c.is_control() || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
}

struct Pending {
    session: EngineStatus,
    path: String,
    body: Value,
    preview: Vec<String>,
}

impl Plan {
    #[cfg(test)]
    fn prepare(self, session: EngineStatus) -> Result<Pending, &'static str> {
        self.prepare_with_project(session, &Value::Null)
    }

    fn prepare_with_project(self, session: EngineStatus, project: &Value) -> Result<Pending, &'static str> {
        if session.state != "ready" || session.token.as_deref().unwrap_or("").is_empty() || session.url.is_none() {
            return Err("session");
        }
        if !id(&self.project_id) || !id(&self.from_version) || !visible(&self.branch)
            || self.branch.trim() != self.branch || self.branch_id.as_deref().is_some_and(|v| !id(v))
            || self.ops.is_empty() || !self.duration.is_finite() || self.duration <= 0.0 {
            return Err("invalid_plan");
        }
        let en = english();
        let mut ops = Vec::new();
        let mut preview = Vec::new();
        let mut right = self.duration;
        let mut remaining = self.duration;
        let mut marks = std::collections::HashSet::new();
        let mut overlays = Vec::new();
        let mut last_end = 0.0;
        for op in self.ops {
            match op {
                Operation::Cut { start, end } => {
                    if !overlays.is_empty() || !marks.is_empty() || !start.is_finite() || !end.is_finite() || start < 0.0 || start >= end || end > right {
                        return Err("invalid_cut");
                    }
                    right = start;
                    remaining -= end - start;
                    if remaining <= 1e-8 { return Err("empty"); }
                    preview.push(if en { format!("Cut {start}–{end} s from all tracks") } else { format!("Wytnij {start}–{end} s ze wszystkich ścieżek") });
                    ops.push(json!({"op":"rippleDelete","start":start,"end":end}));
                }
                Operation::Broll { id: clip_id, media, source, start, end } => {
                    if !id(&clip_id) || !id(&media) || !marks.insert(clip_id.clone())
                        || !start.is_finite() || !end.is_finite() || !source.is_finite()
                        || start < last_end || start >= end || end > remaining + 1e-8 || source < 0.0 {
                        return Err("invalid_broll");
                    }
                    let asset = project["media"].as_array().and_then(|items|
                        items.iter().find(|m| m["id"] == media)).ok_or("missing_media")?;
                    let length = asset["duration"].as_f64().ok_or("missing_media")?;
                    if project["id"] != self.project_id || asset["kind"] != "video"
                        || asset["missing"] == true || asset["status"] == "failed"
                        || source >= length || length < end - start {
                        return Err("invalid_source");
                    }
                    // Anchor near the suggested frame, shifting back at the end of a shot.
                    let from = source.min(length - (end - start));
                    let to = (from + (end - start)).min(length);
                    let ratio = |v: &Value| -> Option<f64> {
                        let r = v["width"].as_f64()? / v["height"].as_f64()?;
                        (r.is_finite() && r > 0.0).then_some(r)
                    };
                    let r = ratio(asset).ok_or("invalid_source")? /
                        ratio(&project["settings"]).ok_or("invalid_format")?;
                    let scale = r.max(1.0 / r);
                    let name = asset["name"].as_str().filter(|n| visible(n)).unwrap_or(&media);
                    preview.push(if en {
                        format!("B-roll · {name} [{media}] {from:.3}–{to:.3} s → {start:.3}–{end:.3} s · fill, muted")
                    } else {
                        format!("B-roll · {name} [{media}] {from:.3}–{to:.3} s → {start:.3}–{end:.3} s · wypełnienie, bez dźwięku")
                    });
                    overlays.push(json!({"id":clip_id,"kind":"media","mediaId":media,"sourceIn":from,
                        "sourceOut":to,"timelineIn":start,"volume":0,"transform":{"scale":scale}}));
                    last_end = end;
                }
                Operation::Mark { marker: m } => {
                    if !m.time.is_finite() || m.time < 0.0 || m.time >= remaining || m.resolved
                        || !id(&m.id) || !marks.insert(m.id.clone()) || !visible(&m.text) {
                        return Err("invalid_marker");
                    }
                    let label = match m.kind.as_str() {
                        "note" => if en { "Marker" } else { "Znacznik" },
                        "chapter" => if en { "Chapter" } else { "Rozdział" },
                        _ => return Err("invalid_marker"),
                    };
                    preview.push(if en { format!("{label} after cuts at {} s · {}", m.time, m.text) } else { format!("{label} po cięciach w {} s · {}", m.time, m.text) });
                    ops.push(json!({"op":"addMarker","marker":{"id":m.id,"time":m.time,"kind":m.kind,"text":m.text,"resolved":false}}));
                }
            }
        }
        if let Some(first) = overlays.first() {
            let track = format!("broll_{}", first["id"].as_str().ok_or("invalid_broll")?);
            ops.push(json!({"op":"addTrack","track":{"id":track,"name":"B-roll","kind":"video","clips":overlays}}));
        }
        let mut body = json!({"branch":self.branch,"fromVersion":self.from_version,
            "description":format!("Andy AI · {} ({})", if en { "selected changes" } else { "wybrane zmiany" }, ops.len()), "ops":ops});
        if let Some(branch_id) = self.branch_id { body["branchId"] = json!(branch_id); }
        Ok(Pending {
            session,
            path: format!("/projects/{}/changes",self.project_id),
            body,
            preview: preview.chunks(6).map(|lines| format!("{} {} · {}\n{} {}\n\n{}",
                if en { "Project" } else { "Projekt" },self.project_id,self.branch,if en { "Version" } else { "Wersja" },self.from_version,lines.join("\n"))).collect(),
        })
    }
}

// Only this command creates the grant. It owns the exact operation list and destination.
// Take the grant before any I/O, even on failure. No retry after an ambiguous response.
struct Consent(Option<Pending>);

impl Consent {
    fn take(&mut self, now: &EngineStatus) -> Result<Pending, &'static str> {
        let mut saved = self.0.take().ok_or("no_consent")?;
        let old = &saved.session;
        if now.state != "ready" || old.token != now.token || old.url != now.url
            || old.pid != now.pid || old.restarts != now.restarts || old.data_dir != now.data_dir {
            return Err("session");
        }
        saved.body["autoApprove"] = json!(true);
        Ok(saved)
    }
}

#[tauri::command]
pub async fn andy_apply(window: WebviewWindow, state: State<'_, AppState>, plan: Plan) -> Result<Value, String> {
    if window.label() != "main" { return Err("window".into()); }
    static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = BUSY.try_lock().map_err(|_| "busy")?;
    let session = state.engine.status();
    let mut project = Value::Null;
    if plan.ops.iter().any(|op| matches!(op, Operation::Broll { .. })) {
        if !id(&plan.project_id) || session.state != "ready" { return Err("invalid_plan".into()); }
        let api = Api::new(session.url.as_deref().ok_or("session")?,session.token.as_deref().ok_or("session")?);
        let mut data: Value = api.get(&format!("/projects/{}", plan.project_id)).await.map_err(|e| e.code)?;
        project = data["project"].take();
        if project["head"] != plan.from_version { return Err("mix_changed".into()); }
    }
    let pending = plan.prepare_with_project(session, &project)?;
    for (i, page) in pending.preview.iter().enumerate() {
        let last = i + 1 == pending.preview.len();
        let title = format!("Andy AI · {} / {}", i+1, pending.preview.len());
        let yes = match (english(), last) {
            (true, true) => "Approve full plan", (true, false) => "Next",
            (false, true) => "Zatwierdź cały plan", (false, false) => "Dalej",
        };
        if !confirm(&window, &title, page, yes).await { return Err("cancelled".into()); }
    }
    let approved = Consent(Some(pending)).take(&state.engine.status())?;
    let session = approved.session;
    let api = Api::new(session.url.as_deref().ok_or("session")?,session.token.as_deref().ok_or("session")?);
    let response: Value = api.post(&approved.path, approved.body).await.map_err(|e| e.code)?;
    Ok(json!({"change":response["change"],"notApplied":response["notApplied"]}))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn session() -> EngineStatus {
        EngineStatus { state:"ready".into(),url:Some("http://127.0.0.1:1234".into()),
            token:Some("test".into()), ..Default::default() }
    }
    fn plan() -> Value {
        json!({"projectId":"p","branch":"main","branchId":"b","fromVersion":"v1","duration":9,
            "ops":[{"op":"rippleDelete","start":1,"end":2}]})
    }
    fn prepare(value: Value) -> Result<Pending, &'static str> {
        serde_json::from_value::<Plan>(value).map_err(|_| "schema")?.prepare(session())
    }
    #[test]
    fn rejects_flags_and_unapproved_operations() {
        for field in ["autoApprove","approval","session","taskId","author","timeline"] {
            let mut value = plan();
            value[field] = json!(true);
            assert!(prepare(value).is_err());
        }
        let mut value = plan();
        for op in [json!({"op":"removeTrack"}),json!({"op":"rippleDelete","start":0,"end":9}),
            json!({"op":"rippleDelete","start":0,"end":2,"autoApprove":true})] {
            value["ops"][0] = op;
            assert!(prepare(value.clone()).is_err());
        }
        assert!(Consent(None).take(&session()).is_err());
    }
    #[test]
    fn grant_owns_the_original_destination_and_plan_once() {
        let mut input = plan();
        let pending = prepare(input.clone()).unwrap();
        assert!(pending.body.get("autoApprove").is_none());
        let mut consent = Consent(Some(pending));
        input["projectId"] = json!("p2");
        input["fromVersion"] = json!("v2");
        input["ops"] = json!([]);
        let sent = consent.take(&session()).unwrap();
        assert_eq!(sent.path,"/projects/p/changes");
        assert_eq!(sent.body["fromVersion"],"v1");
        assert_eq!(sent.body["branchId"],"b");
        assert_eq!(sent.body["ops"],json!([{"op":"rippleDelete","start":1.0,"end":2.0}]));
        assert_eq!(sent.body["autoApprove"],true);
        assert!(consent.take(&session()).is_err());
    }
    #[test]
    fn broll_is_a_muted_overlay_with_bounded_source_and_no_ripple() {
        let project = json!({"id":"p","settings":{"width":1920,"height":1080},
            "media":[{"id":"m","kind":"video","duration":5,"width":1080,"height":1920}]});
        let mut input = plan();
        input["ops"][0] = json!({"op":"insertBroll","id":"c","mediaId":"m","start":1,"end":4,"sourceTime":4});
        let check = |v: Value| serde_json::from_value::<Plan>(v).unwrap().prepare_with_project(session(), &project);
        let pending = check(input.clone()).unwrap();
        let op = &pending.body["ops"][0];
        assert_eq!(op["op"], "addTrack");
        let clip = &op["track"]["clips"][0];
        assert_eq!(clip["volume"], 0);
        assert_eq!(clip["sourceIn"], 2.0);
        assert_eq!(clip["sourceOut"], 5.0);
        assert_eq!(clip["timelineIn"], 1.0);
        assert_eq!(pending.preview.len(), 1);
        for (field, value) in [("mediaId",json!("unknown")),("start",json!(-1)),("end",json!(10)),("sourceTime",json!(5))] {
            let mut bad = input.clone();
            bad["ops"][0][field] = value;
            assert!(check(bad).is_err());
        }
        input["ops"][0]["volume"] = json!(1);
        assert!(prepare(input).is_err());
    }
    #[test]
    fn invalid_session_burns_grant() {
        let mut changed = session();
        changed.token = Some("different".into());
        let mut restarted = session();
        restarted.restarts += 1;
        for current in [changed,restarted] {
            let mut consent = Consent(Some(prepare(plan()).unwrap()));
            assert!(consent.take(&current).is_err());
            assert!(consent.take(&session()).is_err());
        }
    }
}
