"""Track turn-taking independently from face size, using matched detections."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from subject_tracking import speaker_turn

left = [(16, 1)] * 5
right = [(1, 14)] * 5
assert speaker_turn(left, True) == 0
assert speaker_turn(right, True) == 1
assert speaker_turn(left, False) is None
assert speaker_turn(left + [(18, 8)], True) is None
assert speaker_turn(left + right[:1], True) is None
assert speaker_turn(left + right, True) == 1
assert speaker_turn([(60, 0), (0, 1), (0, 2)], True) is None
print("PASS speech gate, turn change, overlap and isolated mouth motion")
