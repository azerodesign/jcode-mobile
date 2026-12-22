package com.azerostudio.jcodemobile

import org.json.JSONObject

/** Mirror of rust/src/diff.rs. permission_request has no structured diff
 *  field in harness API v1 — extract from description, else synthesize
 *  from edit-tool input JSON, else show raw description. */

enum class DiffLineKind { FILE_HEADER, HUNK_HEADER, ADD, REMOVE, CONTEXT, META }

data class DiffLine(val kind: DiffLineKind, val text: String)

data class ParsedDiff(
    val lines: List<DiffLine>,
    val additions: Int,
    val deletions: Int,
    val files: List<String>,
) {
    fun summary(): String = "+$additions −$deletions"
}

object DiffParser {

    fun extractDiff(text: String): String? {
        val lines = text.lines()
        val start = lines.indexOfFirst {
            it.startsWith("diff --git ") || it.startsWith("--- ") ||
                it.startsWith("@@ ") || it.startsWith("+++ ")
        }
        if (start < 0) return null
        val out = mutableListOf<String>()
        for (l in lines.subList(start, lines.size)) {
            val diffish = l.startsWith("diff --git ") || l.startsWith("--- ") ||
                l.startsWith("+++ ") || l.startsWith("@@") || l.startsWith("+") ||
                l.startsWith("-") || l.startsWith(" ") || l.startsWith("\\") ||
                l.startsWith("index ") || l.isEmpty()
            if (!diffish) break
            out.add(l)
        }
        while (out.isNotEmpty() && out.last().isEmpty()) out.removeAt(out.size - 1)
        return if (out.any { it.startsWith("+") || it.startsWith("-") }) out.joinToString("\n") else null
    }

    fun parseUnifiedDiff(text: String): ParsedDiff {
        val lines = mutableListOf<DiffLine>()
        val files = mutableListOf<String>()
        var add = 0
        var del = 0
        for (raw in text.lines()) {
            val kind = when {
                raw.startsWith("diff --git ") -> {
                    raw.split(Regex("\\s+")).getOrNull(3)?.let {
                        val f = it.removePrefix("b/")
                        if (f !in files) files.add(f)
                    }
                    DiffLineKind.FILE_HEADER
                }
                raw.startsWith("--- ") || raw.startsWith("+++ ") -> {
                    if (raw.startsWith("+++ ")) {
                        val f = raw.substring(4).trim().removePrefix("b/")
                        if (f != "/dev/null" && f !in files) files.add(f)
                    }
                    DiffLineKind.FILE_HEADER
                }
                raw.startsWith("@@") -> DiffLineKind.HUNK_HEADER
                raw.startsWith("+") -> { add++; DiffLineKind.ADD }
                raw.startsWith("-") -> { del++; DiffLineKind.REMOVE }
                raw.startsWith("\\") || raw.startsWith("index ") -> DiffLineKind.META
                else -> DiffLineKind.CONTEXT
            }
            lines.add(DiffLine(kind, raw))
        }
        return ParsedDiff(lines, add, del, files)
    }

    fun diffFromToolInput(inputJson: String): ParsedDiff? {
        val v = try { JSONObject(inputJson) } catch (e: Exception) { return null }
        fun field(vararg keys: String): String? =
            keys.firstNotNullOfOrNull { k -> v.optString(k).ifEmpty { null } }
        val path = field("path", "file_path", "filename", "file") ?: "(file)"
        val old = field("old_string", "old_text", "old", "before")
        val new = field("new_string", "new_text", "new", "after", "content")
        return when {
            old != null && new != null -> simpleLineDiff(path, old, new)
            new != null -> simpleLineDiff(path, "", new)
            else -> null
        }
    }

    fun simpleLineDiff(path: String, old: String, new: String): ParsedDiff {
        val a = old.lines().take(400)
        val b = new.lines().take(400)
        val n = a.size
        val m = b.size
        val dp = Array(n + 1) { IntArray(m + 1) }
        for (i in n - 1 downTo 0) {
            for (j in m - 1 downTo 0) {
                dp[i][j] = if (a[i] == b[j]) dp[i + 1][j + 1] + 1
                else maxOf(dp[i + 1][j], dp[i][j + 1])
            }
        }
        val sb = StringBuilder("--- a/$path\n+++ b/$path\n@@ edit @@")
        var i = 0
        var j = 0
        while (i < n && j < m) {
            when {
                a[i] == b[j] -> { sb.append("\n ").append(a[i]); i++; j++ }
                dp[i + 1][j] >= dp[i][j + 1] -> { sb.append("\n-").append(a[i]); i++ }
                else -> { sb.append("\n+").append(b[j]); j++ }
            }
        }
        while (i < n) { sb.append("\n-").append(a[i]); i++ }
        while (j < m) { sb.append("\n+").append(b[j]); j++ }
        return parseUnifiedDiff(sb.toString())
    }

    fun bestDiff(description: String, toolInput: String?): ParsedDiff? {
        extractDiff(description)?.let {
            val d = parseUnifiedDiff(it)
            if (d.lines.isNotEmpty()) return d
        }
        return toolInput?.let { diffFromToolInput(it) }
    }
}
