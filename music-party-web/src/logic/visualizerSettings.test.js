import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_VISUALIZER_GAIN,
    MIN_VISUALIZER_GAIN,
    MAX_VISUALIZER_GAIN,
    clampVisualizerGain,
    normalizeVisualizerSettings,
    getVisualizerGain,
    setActiveVisualizerGain
} from './visualizerSettings.js';

test('visualizer gain normalizes bounds, precision and invalid input safely', () => {
    assert.deepEqual(normalizeVisualizerSettings(), { gain: DEFAULT_VISUALIZER_GAIN });
    assert.deepEqual(normalizeVisualizerSettings({ gain: 'bad' }), { gain: DEFAULT_VISUALIZER_GAIN });
    assert.equal(clampVisualizerGain(0.1), MIN_VISUALIZER_GAIN);
    assert.equal(clampVisualizerGain(9.9), MAX_VISUALIZER_GAIN);
    assert.equal(clampVisualizerGain(1.337), 1.34);
});

test('setActiveVisualizerGain updates module state and clamps cleanly', () => {
    setActiveVisualizerGain(1.75);
    assert.equal(getVisualizerGain(), 1.75);
    setActiveVisualizerGain(5);
    assert.equal(getVisualizerGain(), MAX_VISUALIZER_GAIN);
    setActiveVisualizerGain(DEFAULT_VISUALIZER_GAIN);
    assert.equal(getVisualizerGain(), DEFAULT_VISUALIZER_GAIN);
});
