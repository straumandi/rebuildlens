//! Display safety for text taken from imported Turbo summaries.

/// Characters that reorder or hide displayed text (Unicode bidirectional controls).
fn reorders_text(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}
/// Removes control characters (keeping newlines and tabs) and bidirectional overrides.
pub fn terminal_safe(value: &str) -> String {
    value
        .chars()
        .filter(|c| (!c.is_control() || *c == '\n' || *c == '\t') && !reorders_text(*c))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn terminal_text_drops_escapes_and_reordering() {
        assert_eq!(
            terminal_safe("\u{1b}[2Japps/web#build\u{202E}gpj.exe\u{7}\n\tok"),
            "[2Japps/web#buildgpj.exe\n\tok"
        );
    }
    proptest! {
        #[test]
        fn terminal_safe_never_emits_controls(input in any::<String>()) {
            let out = terminal_safe(&input);
            prop_assert!(out.chars().all(|c| c == '\n' || c == '\t' || !(c.is_control() || reorders_text(c))));
        }
    }
}
