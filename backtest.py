#!/usr/bin/env python3
"""Baseline walk-forward backtest for Mega 6/45 CSV history.
Python standard library only. CSV columns: draw_id,date,n1,n2,n3,n4,n5,n6
"""
import argparse
import csv
import random
from collections import Counter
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

def main():
    p = argparse.ArgumentParser()
    p.add_argument("csv_file", type=Path)
    p.add_argument("--tickets", type=int, default=10)
    p.add_argument("--seed", type=int, default=645)
    args = p.parse_args()
    if not 1 <= args.tickets <= 10:
        p.error("--tickets phải trong khoảng 1..10")
    draws = load_draws(args.csv_file)
    rng = random.Random(args.seed)
    if len(draws) < 2:
        raise SystemExit("Cần ít nhất 2 kỳ để backtest.")
    total_hit3 = total_hit4 = total_hit5 = total_hit6 = 0
    hit_any = 0
    tested = 0
    # Honest baseline: generate tickets without using future draw data.
    for _, _, actual in draws[1:]:
        tickets = [random_ticket(rng) for _ in range(args.tickets)]
        hits = [len(t & actual) for t in tickets]
        total_hit3 += sum(h >= 3 for h in hits)
        total_hit4 += sum(h >= 4 for h in hits)
        total_hit5 += sum(h >= 5 for h in hits)
        total_hit6 += sum(h == 6 for h in hits)
        hit_any += any(h >= 3 for h in hits)
        tested += 1
    print(f"Draws tested: {tested}; tickets/draw: {args.tickets}")
    print(f"Draws with >=1 ticket matching 3+: {hit_any}/{tested} ({hit_any/tested:.2%})")
    print(f"Ticket matches 3+: {total_hit3}; 4+: {total_hit4}; 5+: {total_hit5}; 6: {total_hit6}")
    print("Lưu ý: đây là baseline random, không phải dự báo hay đảm bảo lợi nhuận.")

if __name__ == "__main__":
    main()
