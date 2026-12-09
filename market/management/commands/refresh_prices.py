import json
import os
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from requests import RequestException
from rest_framework.exceptions import ValidationError

from market.feeds import approved_json_rows, import_rows, saved_html_rows
from market.fixtures import PLATFORMS, fixture_rows
from market.models import Platform


class Command(BaseCommand):
    help = "Refresh comparison prices from fixtures, a saved export, or a provider-approved HTTPS feed."

    def add_arguments(self, parser):
        parser.add_argument("--platform")
        sources = parser.add_mutually_exclusive_group()
        sources.add_argument("--json-file", type=Path)
        sources.add_argument("--html-file", type=Path)
        sources.add_argument("--approved-url", action="store_true", help="Read BASKETWISE_FEED_URL from the environment.")

    def handle(self, **options):
        selection = options["platform"]
        external = options["json_file"] or options["html_file"] or options["approved_url"]
        if external and not selection:
            raise CommandError("Specify --platform for a file or URL feed.")
        platforms = list(Platform.objects.filter(slug=selection)) if selection else list(Platform.objects.all())
        if not platforms:
            raise CommandError("Platform missing. Run seed_demo or create a Platform record in manage.py shell.")
        for platform in platforms:
            try:
                if external:
                    run = import_rows(platform, self.external_rows(options), "approved")
                elif platform.slug in PLATFORMS:
                    run = import_rows(platform, fixture_rows(platform.slug), "fixture")
                else:
                    continue
            except (ValueError, OSError, RequestException, ValidationError) as error:
                raise CommandError(f"{platform.name}: {error}") from error
            self.stdout.write(self.style.SUCCESS(
                f"{platform.name}: {run.imported} new observations, {run.unmatched} unmatched ({run.source})."
            ))

    def external_rows(self, options):
        if options["json_file"]:
            payload = json.loads(options["json_file"].read_text(encoding="utf-8"))
            if not isinstance(payload, list):
                raise ValueError("The JSON export must contain an array.")
            yield from payload
        elif options["html_file"]:
            yield from saved_html_rows(options["html_file"].read_text(encoding="utf-8"))
        else:
            url = os.getenv("BASKETWISE_FEED_URL")
            if not url:
                raise ValueError("Set BASKETWISE_FEED_URL for the approved provider.")
            yield from approved_json_rows(url, os.getenv("BASKETWISE_FEED_TOKEN"))
