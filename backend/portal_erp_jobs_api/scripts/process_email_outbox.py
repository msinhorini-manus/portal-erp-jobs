#!/usr/bin/env python3
"""Explicit finite outbox processor; this file installs/starts no background service.

Run only in an authorized execution environment with the Jobs configuration:
    python scripts/process_email_outbox.py --once --limit 20

Production scheduling/supervision is a separate, explicitly authorized release task.
No loop, retries, timer, ad-hoc thread, server, schema creation or activation here.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import sys


def _limit(value):
    try:
        limit = int(value)
    except ValueError:
        raise argparse.ArgumentTypeError('limit must be an integer') from None
    if not 1 <= limit <= 1000:
        raise argparse.ArgumentTypeError('limit must be between 1 and 1000')
    return limit


def main(argv=None):
    parser = argparse.ArgumentParser(description='Process one finite batch of Jobs email outbox rows.')
    parser.add_argument('--once', action='store_true', required=True,
                        help='Required: process one batch and exit (no daemon/loop).')
    parser.add_argument('--limit', type=_limit, default=20, help='Maximum claims in this batch, 1-1000 (default 20).')
    args = parser.parse_args(argv)
    # Parse before importing the application: --help and invalid arguments never open a DB.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from src.main import app
    from src.config import db
    from src.services.email_events import process_pending
    with app.app_context():
        try:
            count = process_pending(limit=args.limit)
        except Exception:
            db.session.rollback()
            print('email_outbox: batch failed; committed claims are not retried automatically', file=sys.stderr)
            return 1
        finally:
            db.session.remove()
    print(f'email_outbox: processed={count}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
