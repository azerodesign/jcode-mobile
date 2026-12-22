//! Unified-diff extraction + parsing for the approve/reject viewer.
//!
//! Reality check: the harness API `permission_request` carries only
//! `tool_name` + `description` (free text). There is no structured diff
//! field. So the viewer extracts a unified diff from the description when
//! present, or synthesizes one from edit-tool input JSON
//! (`old_string`/`new_string`, `old_text`/`new_text`, `content`) streamed
//! via `tool_input_delta`. When neither exists, the UI shows the raw
//! description and still offers approve/reject. Honest degradation.

use crate::json::{self, Json};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffLineKind {
    FileHeader,
    HunkHeader,
    Add,
    Remove,
    Context,
    Meta,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub text: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ParsedDiff {
    pub lines: Vec<DiffLine>,
    pub additions: usize,
    pub deletions: usize,
    pub files: Vec<String>,
}

impl ParsedDiff {
    pub fn is_empty(&self) -> bool {
        self.lines.is_empty()
    }
    pub fn summary(&self) -> String {
        format!("+{} −{}", self.additions, self.deletions)
    }
}

/// Extract a unified diff embedded in free text (permission description).
/// Returns None when the text contains no diff-looking block.
pub fn extract_diff(text: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.iter().position(|l| {
        l.starts_with("diff --git ")
            || l.starts_with("--- ")
            || l.starts_with("@@ ")
            || l.starts_with("+++ ")
    })?;
    // take from start while lines look diff-ish or blank
    let mut out: Vec<&str> = Vec::new();
    for l in &lines[start..] {
        let diffish = l.starts_with("diff --git ")
            || l.starts_with("--- ")
            || l.starts_with("+++ ")
            || l.starts_with("@@")
            || l.starts_with('+')
            || l.starts_with('-')
            || l.starts_with(' ')
            || l.starts_with('\\')
            || l.starts_with("index ")
            || l.is_empty();
        if !diffish {
            break;
        }
        out.push(l);
    }
    while out.last().map(|l| l.is_empty()).unwrap_or(false) {
        out.pop();
    }
    if out.iter().any(|l| l.starts_with('+') || l.starts_with('-')) {
        Some(out.join("\n"))
    } else {
        None
    }
}

pub fn parse_unified_diff(text: &str) -> ParsedDiff {
    let mut d = ParsedDiff::default();
    for raw in text.lines() {
        let kind = if raw.starts_with("diff --git ") {
            if let Some(f) = raw.split_whitespace().nth(3) {
                d.files.push(f.trim_start_matches("b/").to_string());
            }
            DiffLineKind::FileHeader
        } else if raw.starts_with("--- ") || raw.starts_with("+++ ") {
            if raw.starts_with("+++ ") {
                let f = raw[4..].trim().trim_start_matches("b/");
                if f != "/dev/null" && !d.files.iter().any(|x| x == f) {
                    d.files.push(f.to_string());
                }
            }
            DiffLineKind::FileHeader
        } else if raw.starts_with("@@") {
            DiffLineKind::HunkHeader
        } else if raw.starts_with('+') {
            d.additions += 1;
            DiffLineKind::Add
        } else if raw.starts_with('-') {
            d.deletions += 1;
            DiffLineKind::Remove
        } else if raw.starts_with('\\') || raw.starts_with("index ") {
            DiffLineKind::Meta
        } else {
            DiffLineKind::Context
        };
        d.lines.push(DiffLine { kind, text: raw.to_string() });
    }
    d
}

/// Synthesize a diff from edit/write tool input JSON (streamed input delta
/// accumulated by the client). Handles common field spellings.
pub fn diff_from_tool_input(input_json: &str) -> Option<ParsedDiff> {
    let v = json::parse(input_json).ok()?;
    let path = ["path", "file_path", "filename", "file"]
        .iter()
        .find_map(|k| v.str_field(k))
        .unwrap_or("(file)");
    let old = ["old_string", "old_text", "old", "before"]
        .iter()
        .find_map(|k| v.str_field(k));
    let new = ["new_string", "new_text", "new", "after", "content"]
        .iter()
        .find_map(|k| v.str_field(k));
    match (old, new) {
        (Some(o), Some(n)) => Some(simple_line_diff(path, o, n)),
        (None, Some(n)) => Some(simple_line_diff(path, "", n)),
        _ => None,
    }
}

/// Naive LCS line diff — fine for permission-preview sizes; caps input.
pub fn simple_line_diff(path: &str, old: &str, new: &str) -> ParsedDiff {
    let a: Vec<&str> = old.lines().take(400).collect();
    let b: Vec<&str> = new.lines().take(400).collect();
    let (n, m) = (a.len(), b.len());
    // LCS lengths table
    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if a[i] == b[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }
    let mut text = format!("--- a/{path}\n+++ b/{path}\n@@ edit @@");
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if a[i] == b[j] {
            text.push_str("\n ");
            text.push_str(a[i]);
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            text.push_str("\n-");
            text.push_str(a[i]);
            i += 1;
        } else {
            text.push_str("\n+");
            text.push_str(b[j]);
            j += 1;
        }
    }
    while i < n {
        text.push_str("\n-");
        text.push_str(a[i]);
        i += 1;
    }
    while j < m {
        text.push_str("\n+");
        text.push_str(b[j]);
        j += 1;
    }
    parse_unified_diff(&text)
}

/// Best-effort: description diff first, then tool-input diff.
pub fn best_diff(description: &str, tool_input: Option<&str>) -> Option<ParsedDiff> {
    if let Some(raw) = extract_diff(description) {
        let d = parse_unified_diff(&raw);
        if !d.is_empty() {
            return Some(d);
        }
    }
    tool_input.and_then(diff_from_tool_input)
}

pub fn json_escape(s: &str) -> String {
    Json::Str(s.to_string()).to_string_compact()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "Edit src/main.rs\n\ndiff --git a/src/main.rs b/src/main.rs\n--- a/src/main.rs\n+++ b/src/main.rs\n@@ -1,3 +1,3 @@\n fn main() {\n-    println!(\"old\");\n+    println!(\"new\");\n }\n\nDone thinking.";

    #[test]
    fn extract_and_parse() {
        let raw = extract_diff(SAMPLE).expect("diff found");
        assert!(!raw.contains("Done thinking"));
        let d = parse_unified_diff(&raw);
        assert_eq!(d.additions, 1);
        assert_eq!(d.deletions, 1);
        assert_eq!(d.files, vec!["src/main.rs".to_string()]);
        assert_eq!(d.summary(), "+1 −1");
    }

    #[test]
    fn no_diff_in_plain_text() {
        assert!(extract_diff("Run cargo test?").is_none());
        assert!(best_diff("Run cargo test?", None).is_none());
    }

    #[test]
    fn diff_from_edit_tool_input() {
        let input = r#"{"path":"src/lib.rs","old_string":"let x = 1;\nlet y = 2;","new_string":"let x = 10;\nlet y = 2;\nlet z = 3;"}"#;
        let d = diff_from_tool_input(input).expect("synth diff");
        assert_eq!(d.additions, 2);
        assert_eq!(d.deletions, 1);
        assert_eq!(d.files, vec!["src/lib.rs".to_string()]);
    }

    #[test]
    fn write_tool_input_is_all_additions() {
        let d = diff_from_tool_input(r#"{"file_path":"a.txt","content":"satu\ndua"}"#).unwrap();
        assert_eq!(d.additions, 2);
        assert_eq!(d.deletions, 0);
    }
}
