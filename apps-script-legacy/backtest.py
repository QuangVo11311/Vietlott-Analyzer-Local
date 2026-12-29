#!/usr/bin/env python3
"""Walk-forward baseline and portfolio backtest for Mega 6/45.

Python standard library only. CSV columns: draw_id,date,n1,n2,n3,n4,n5,n6
"""
import argparse
import csv
import random
from pathlib import Path


def load_draws(path):
    draws = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            nums = tuple(sorted(int(row[f"n{i}"]) for i in range(1, 7)))
            if len(set(nums)) != 6 or min(nums) < 1 or max(nums) > 45:
                raise ValueError(f"Dữ liệu không hợp lệ: {row}")
            draws.append((row["draw_id"], row["date"], set(nums)))
    return draws


def random_ticket(rng):
    return set(rng.sample(range(1, 46), 6))


def distribution_score(nums):
    ordered = sorted(nums)
    odd = sum(n % 2 for n in ordered)
    low = sum(n <= 22 for n in ordered)
    total = sum(ordered)
    consecutive = sum(
        ordered[i] - ordered[i - 1] == 1
        for i in range(1, len(ordered))
    )
    return (
        10
        - abs(odd - 3) * 0.7
        - abs(low - 3) * 0.7
        - abs(total - 138) / 45
        - consecutive * 0.35
    )


def heuristic_portfolio(rng, count):
    pool_size = max(300, count * 100)
    candidates = []
    seen = set()
    while len(candidates) < pool_size:
        nums = random_ticket(rng)
        key = frozenset(nums)
        if key in seen:
            continue
        seen.add(key)
        candidates.append((key, distribution_score(key)))

    selected = []
    while len(selected) < count:
        best_index = 0
        best_value = float("-inf")
        for index, (candidate, score) in enumerate(candidates):
            overlap_penalty = sum(
                len(candidate & chosen) ** 2
                for chosen in selected
            )
            value = score - overlap_penalty * 1.8
            if value > best_value:
                best_value = value
                best_index = index
        chosen, _ = candidates.pop(best_index)
        selected.append(chosen)
    return [set(nums) for nums in selected]


def evaluate(tickets, actual):
    hits = [len(ticket & actual) for ticket in tickets]
    return {
        "hit3": sum(hit >= 3 for hit in hits),
        "hit4": sum(hit >= 4 for hit in hits),
        "hit5": sum(hit >= 5 for hit in hits),
        "hit6": sum(hit == 6 for hit in hits),
        "hit_any": any(hit >= 3 for hit in hits),
    }


def print_result(name, totals, tested):
    print(
        f"{name}: draws with >=1 ticket matching 3+: "
        f"{totals['hit_any']}/{tested} "
        f"({totals['hit_any']/tested:.2%})"
    )
    print(
        f"{name}: ticket matches 3+: {totals['hit3']}; "
        f"4+: {totals['hit4']}; 5+: {totals['hit5']}; "
        f"6: {totals['hit6']}"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv_file", type=Path)
    parser.add_argument("--tickets", type=int, default=10)
    parser.add_argument("--seed", type=int, default=645)
    args = parser.parse_args()
    if not 1 <= args.tickets <= 10:
        parser.error("--tickets phải trong khoảng 1..10")

    draws = load_draws(args.csv_file)
    if len(draws) < 2:
        raise SystemExit("Cần ít nhất 2 kỳ để backtest.")

    baseline_rng = random.Random(args.seed)
    heuristic_rng = random.Random(args.seed)
    totals = {
        "baseline": {"hit3": 0, "hit4": 0, "hit5": 0, "hit6": 0, "hit_any": 0},
        "heuristic": {"hit3": 0, "hit4": 0, "hit5": 0, "hit6": 0, "hit_any": 0},
    }
    tested = 0

    # Generate only from the current/prior timeline; actual future draws are
    # never used by either strategy.
    for _, _, actual in draws[1:]:
        baseline = [random_ticket(baseline_rng) for _ in range(args.tickets)]
        heuristic = heuristic_portfolio(heuristic_rng, args.tickets)
        for name, tickets in (
            ("baseline", baseline),
            ("heuristic", heuristic),
        ):
            result = evaluate(tickets, actual)
            for metric, value in result.items():
                totals[name][metric] += value
        tested += 1

    print(f"Draws tested: {tested}; tickets/draw: {args.tickets}")
    print_result("Baseline random", totals["baseline"], tested)
    print_result("Distribution + diversity", totals["heuristic"], tested)
    print("Lưu ý: kết quả là baseline/heuristic, không phải dự báo hay đảm bảo lợi nhuận.")


if __name__ == "__main__":
    main()
