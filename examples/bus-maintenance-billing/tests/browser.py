"""Exercise the billing form with a fresh Chrome profile in each timezone."""
import os
from pathlib import Path
import subprocess
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def check_billing_flow(page, origin):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin)
    page.locator("#new-bill").click()
    page.locator("#vendorId").select_option("vendor-1")
    page.locator("#invoiceDate").fill("2026-12-01")
    expect(page.locator("#dueDate")).to_have_value("2026-12-31")
    page.locator("#dueDate").fill("2027-01-10")
    page.locator("#invoiceDate").fill("2026-12-02")
    expect(page.locator("#dueDate")).to_have_value("2027-01-10")

    page.locator("#invoiceNumber").fill("BROWSER-DRAFT")
    page.get_by_role("textbox", name="Description", exact=True).fill("Workshop service")
    page.locator("#back-bills").click()
    page.locator("#new-bill").click()
    expect(page.locator("#invoiceNumber")).to_have_value("BROWSER-DRAFT")
    expect(page.get_by_label("Description", exact=True)).to_have_value("Workshop service")
    page.locator("#invoiceNumber").fill("BROWSER-RELOAD")
    page.reload()
    expect(page.locator("#invoiceNumber")).to_have_value("BROWSER-RELOAD")
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#discard-draft").click()
    page.reload()
    expect(page.locator("#invoiceNumber")).to_have_value("")
    expect(page.get_by_label("Description", exact=True)).to_have_value("")

    page.locator("#vendorId").select_option("vendor-1")
    page.locator("#busId").select_option("bus-1")
    page.locator("#invoiceNumber").fill("BROWSER-INVOICE")
    page.locator("#jobCardNumber").fill("BROWSER-JOB")
    page.get_by_label("Description", exact=True).fill("Workshop service")
    page.get_by_label("Rate (₹)", exact=True).fill("100.00")
    expect(page.locator(".summary-row.total")).to_contain_text("₹118.00")
    page.locator("#save-bill").click()
    page.get_by_role("button", name="Verify bill", exact=True).click()
    page.get_by_role("button", name="Approve for payment", exact=True).click()
    page.locator("#paymentReference").fill("BROWSER-LOCAL")
    page.locator("#payment-form button[type=submit]").click()
    page.reload()
    expect(page.get_by_text("payment has been recorded for this invoice.", exact=False)).to_be_visible()
    page.locator("#back-bills").click()
    page.locator("#new-bill").click()
    expect(page.locator("#invoiceNumber")).to_have_value("")
    assert not errors, errors


def main():
    root = Path(__file__).resolve().parents[1]
    with subprocess.Popen(["node", "server.mjs"], cwd=root, env={**os.environ, "PORT": "0"},
                          stdout=subprocess.PIPE, text=True) as server:
        try:
            url = urlparse(server.stdout.readline().strip().split()[-1])
            assert url.hostname == "localhost" and url.port
            with sync_playwright() as driver:
                browser = driver.chromium.launch(channel="chrome")
                for timezone in ("Asia/Kolkata", "UTC"):
                    with browser.new_context(timezone_id=timezone) as context:
                        check_billing_flow(context.new_page(), f"http://127.0.0.1:{url.port}")
                    print(f"Billing browser workflow passed in {timezone}")
                browser.close()
        finally:
            server.terminate()


if __name__ == "__main__":
    main()
