// When GPU timers are unavailable, test whether lowering render resolution
// actually improves delivery. A 30 Hz display or CPU-bound camera path can
// otherwise cause a permanent and ineffective quality reduction.
function createFrameCadence() {
    const samples: number[] = [];
    let trial: { ms: number; previous: number; lowering: boolean } | undefined,
        cooldown = 0;
    function reset(level: number) {
        const stable = trial ? trial.previous : level;
        samples.length = 0;
        if (trial) cooldown = 0;
        trial = undefined;
        return stable;
    }
    return {
        reset,
        observe(now: number, interval: number, level: number, maxLevel: number) {
            if (!(interval >= 3 && interval <= 240)) {
                return reset(level);
            }
            if (now < cooldown) return level;
            samples.push(interval);
            // Probe early on sustained overload, but ignore isolated slow frames.
            const overloaded = samples.length === 8 && samples.every(ms => ms >= 32);
            if (samples.length < (trial ? 10 : overloaded ? 8 : 16)) return level;
            const median = samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
            samples.length = 0;
            if (trial) {
                const improved = trial.lowering ? median < trial.ms * 0.9 : median < 20;
                if (!improved) level = trial.previous;
                cooldown = now + (improved ? 1200 : 7000);
                trial = undefined;
                return level;
            }
            const lowering = median > 24 && level < maxLevel;
            if (!lowering && !(median < 18 && level > 0)) return level;
            trial = { ms: median, previous: level, lowering };
            // Ignore target reallocations and the first queued frames.
            cooldown = now + 250;
            return lowering ? level + 1 : level - 1;
        }
    };
}
export { createFrameCadence };
