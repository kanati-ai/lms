/**
 * A signing key for the product's own tests of published add-ons only (test plan BR). No site trusts it except the
 * site the browser tests run against (playwright.config.ts). Never sign a list any other site reads with it.
 */
export const TEST_LIST_PUBLIC_KEY = "RMFNGOhQfDeURgstqNojFHrSlGvolm67Pyp5BUyRsRA=";
export const TEST_LIST_PRIVATE_KEY = "MC4CAQAwBQYDK2VwBCIEIP1RaAv/my4FT6Nqx1U3jJ1TGqNPd9JgptriN2QYWcr9"; // gitleaks:allow (test-only key)
