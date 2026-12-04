# Detector fixture and FleetLedger example

The test in `test/release-integration.test.mjs` creates a deliberately broken SQL schema,
JavaScript tenant read, and JSX image, then replaces them with corrected examples. Run:

```sh
node --test test/release-integration.test.mjs
```

The first fixture must report `float-money`, `tenant-from-request`, `secret-in-repo`, and
`img-missing-alt`; those four findings must disappear after their corresponding fixes. This
is a regression test for detector behavior, not a comparison of two agent-built products
or proof of a launch-ready application.

[FleetLedger](../examples/bus-maintenance-billing/README.md) is a browser-local billing
example contributed in [pull request #7](https://github.com/chaitu237/Ship-without-me/pull/7).
Run `npm test --prefix examples/bus-maintenance-billing` from the checkout. Its domain
tests cover integer money, GST validation, unsafe totals, workflow status, duplicates
and CSV handling. It is designed for a single trusted workstation. The Chrome test in
`examples/bus-maintenance-billing/tests/browser.py` covers draft recovery, vendor terms,
and a new invoice through verification, approval, recorded payment and reload in UTC
and Asia/Kolkata. Multi-user persistence remains outside the example's scope.

A credible product-judgment comparison needs the same brief, recorded independent runs,
their artifacts and commands, and explicit review of both outcomes. It has not yet been
completed here.
