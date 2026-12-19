"""Real-browser check for the saved-copy banner and automatic recovery.

The worker harness in sw_behaviour.js runs the service worker against fake caches. This drives the
real Django pages in Chromium: warm a few staff pages, go offline, check the saved copy is labelled
and faded, then go online and check the recovery script reloads the live page.
"""

import pytest
from playwright.sync_api import sync_playwright

from accounts.tests.factories import make_org, make_property
from accounts.tests.test_isolation import login

pytestmark = pytest.mark.django_db(transaction=True)


def test_offline_copy_is_labelled_and_recovers(live_server, client):
    owner = make_org("Offline banner test")
    make_property(owner.organization)
    login(client, owner)
    sessionid = client.cookies["sessionid"].value

    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch(channel="chrome", args=["--no-sandbox"])
        except Exception:
            try:
                browser = pw.chromium.launch(args=["--no-sandbox"])
            except Exception:
                pytest.skip("Chromium is not available for the offline browser test")
        context = browser.new_context()
        try:
            context.add_cookies([{"name": "sessionid", "value": sessionid, "url": live_server.url}])

            warm = context.new_page()
            for path in ("/tenants/", "/properties/", "/leases/"):
                warm.goto(live_server.url + path, wait_until="networkidle")
            warm.wait_for_function(
                "async () => (await caches.open('lpmspages-1').then(c => c.keys())).length >= 3",
                timeout=20000,
            )

            page = context.new_page()
            page.goto(live_server.url + "/tenants/", wait_until="networkidle")
            page.wait_for_function("!!navigator.serviceWorker.controller", timeout=15000)

            context.set_offline(True)
            page.goto(live_server.url + "/properties/", wait_until="domcontentloaded")
            assert page.get_attribute("body", "data-offline-copy") == ""
            page.get_by_text("No connection.").first.wait_for(timeout=15000)
            assert page.locator("[data-offline-notice]").first.is_visible()
            assert page.locator(".offline-unavailable").count() > 0

            context.set_offline(False)
            page.wait_for_function("!document.body.hasAttribute('data-offline-copy')", timeout=20000)
            page.wait_for_load_state("networkidle")
            assert page.locator("[data-offline-notice]").count() == 0
        finally:
            browser.close()