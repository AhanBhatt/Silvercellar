"""Render three editable matches of any two photographs from the command line."""
import argparse
from pathlib import Path
import time

from silvercellar import advisor, engine, imaging
from silvercellar.exchange import load_recipe, save_recipe
from silvercellar.model import DATA, STOCKS, Settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DATA/'demos'/'Hansaplatz.jpg')
    parser.add_argument('--reference', type=Path, default=DATA/'demos'/'Urban Street 02.jpg')
    parser.add_argument('--settings', type=Path, help='Optional .silver recipe or JSON settings')
    parser.add_argument('--lock', nargs='+', default=[], choices=advisor.LOCKS)
    parser.add_argument('--output', type=Path, default=Path('.cache/advisor'))
    args = parser.parse_args()
    settings = load_recipe(args.settings, 1) if args.settings else Settings()
    source, target = (imaging.read(p, max_side=1100) for p in (args.source, args.reference))
    start = time.perf_counter()
    matches = advisor.match(source, target, settings, locked=args.lock)
    print(f'{len(matches)} matches in {time.perf_counter()-start:.2f} s on {engine.device()}')
    args.output.mkdir(parents=True, exist_ok=True)
    for i, match in enumerate(matches, 1):
        out = args.output / f'match-{i}'
        out.with_suffix('.json').write_text(match.settings.dump()+'\n', encoding='utf-8')
        save_recipe(out.with_suffix('.silver'), match.settings)
        preview = engine.render(source, match.settings, max_size=1100)
        imaging.write(out.with_suffix('.jpg'), preview, 'jpeg')
        print(out, STOCKS[match.settings.stock], f'confidence {match.confidence:.1%}',
              f'loss {match.score:.3f}', match.reason)


if __name__ == '__main__':
    main()
