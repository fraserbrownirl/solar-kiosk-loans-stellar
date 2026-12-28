import argparse
import math
import sqlite3
from datetime import datetime, timezone

from vrmhttp import vrm_encode

parser = argparse.ArgumentParser()
parser.add_argument("--days", type=int, default=14)
parser.add_argument("--daily-kwh", type=float, default=8.0)
parser.add_argument("--phase", type=float, default=0.0)
parser.add_argument("--end-epoch", type=int)
args = parser.parse_args()
if args.days < 1 or args.days > 30:
    raise ValueError("days must be between 1 and 30")
if args.daily_kwh <= 0 or args.daily_kwh > 100:
    raise ValueError("daily-kwh must be between 0 and 100")

now = datetime.now(timezone.utc)
now_timestamp = int(now.timestamp())
end_minute = now.minute - now.minute % 15
end = args.end_epoch or int(now.replace(minute=end_minute, second=0, microsecond=0).timestamp())
start = end - args.days * 86_400
conn = sqlite3.connect("/data/db/vrmlogger-backlog.sqlite3")
inserted = 0
for timestamp in range(start, end, 900):
    hour = ((timestamp % 86_400) / 3600) + args.phase
    daylight = max(0.0, math.sin((hour - 6) * math.pi / 12))
    value = args.daily_kwh * daylight / 16
    et = datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y%m%d%H%M")
    if conn.execute("SELECT 1 FROM queue WHERE data LIKE ?", (f"%Et={et}%",)).fetchone():
        continue
    data = vrm_encode(3, {
        "Gc": 0, "Gb": 0, "gc": 0, "gb": 0,
        "Pb": 0, "Pc": value, "Pg": 0, "Bc": 0, "Bg": 0,
        "To": 0, "Tgs": 0, "Tg": 0, "Ti": 0, "Et": et,
    })
    conn.execute("INSERT INTO queue(timestamp, data) VALUES (?, ?)", (now_timestamp, data))
    inserted += 1
conn.commit()
conn.close()
print(f"Inserted {inserted} synthetic kWh deltas at 15-minute intervals")
