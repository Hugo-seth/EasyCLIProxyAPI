/// Token dimensions explicitly present in a source sample.
/// Derived values are not observable unless their source field was present.
#[derive(Debug, Default, Clone, Copy)]
pub(crate) struct ObservedTokens {
    pub(crate) input: bool,
    pub(crate) output: bool,
    pub(crate) cache_read: bool,
    pub(crate) cache_creation: bool,
    pub(crate) reasoning: bool,
    pub(crate) reported_free: bool,
}

impl ObservedTokens {
    pub(crate) fn input(self, n: u64) -> Option<u64> {
        (self.input).then_some(n)
    }

    pub(crate) fn output(self, n: u64) -> Option<u64> {
        (self.output).then_some(n)
    }

    pub(crate) fn cache_read(self, n: u64) -> Option<u64> {
        (self.cache_read).then_some(n)
    }

    pub(crate) fn cache_creation(self, n: u64) -> Option<u64> {
        (self.cache_creation).then_some(n)
    }

    pub(crate) fn reasoning(self, n: u64) -> Option<u64> {
        (self.reasoning).then_some(n)
    }
}
