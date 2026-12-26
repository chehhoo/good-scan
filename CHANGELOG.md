# Changelog

## [1.21.2](https://github.com/chehhoo/good-scan/compare/v1.21.1...v1.21.2) (2026-12-26)


### Bug Fixes

* keep scans fast when the phone holds many pickups ([#119](https://github.com/chehhoo/good-scan/issues/119)) ([1ff2d6f](https://github.com/chehhoo/good-scan/commit/1ff2d6fefccf6ebe5dd9cc6fdda5b69a6b608a79))

## [1.21.1](https://github.com/chehhoo/good-scan/compare/v1.21.0...v1.21.1) (2026-12-18)


### Bug Fixes

* wait longer for good-api, keep storage, and confirm Undo ([#117](https://github.com/chehhoo/good-scan/issues/117)) ([750884d](https://github.com/chehhoo/good-scan/commit/750884d9d835fc8a3f57f7ef30194f58586dd473))

## [1.21.0](https://github.com/chehhoo/good-scan/compare/v1.20.1...v1.21.0) (2026-12-18)


### Features

* send each scan at once and refresh pickups by meal ([#114](https://github.com/chehhoo/good-scan/issues/114)) ([bf5e905](https://github.com/chehhoo/good-scan/commit/bf5e905bc313d55ac557448d3b6a55a3cc9b7fb2))

## [1.20.1](https://github.com/chehhoo/good-scan/compare/v1.20.0...v1.20.1) (2026-12-12)


### Bug Fixes

* improve out-of-window meal warning placement and message ([#111](https://github.com/chehhoo/good-scan/issues/111)) ([5d1d039](https://github.com/chehhoo/good-scan/commit/5d1d03966da05db7efed4cd4498851348a9109ab))

## [1.20.0](https://github.com/chehhoo/good-scan/compare/v1.19.0...v1.20.0) (2026-12-11)


### Features

* separate person lookup from event meal stats on the Stats tab ([#109](https://github.com/chehhoo/good-scan/issues/109)) ([fb58d37](https://github.com/chehhoo/good-scan/commit/fb58d37337951089ac25057cdd8f5631cf1e7ae4))
* warn when manually selected meal is outside its time window ([#108](https://github.com/chehhoo/good-scan/issues/108)) ([dd8d451](https://github.com/chehhoo/good-scan/commit/dd8d45160f27bcfaf4e321378fd681df09228ebd))


### Bug Fixes

* debounce QR scan — require 400ms steady detection before firing ([#101](https://github.com/chehhoo/good-scan/issues/101)) ([110b9f0](https://github.com/chehhoo/good-scan/commit/110b9f06aa59367c9b73e4027578c14b085b1ce2))
* increase QR scan debounce to 1000ms ([#104](https://github.com/chehhoo/good-scan/issues/104)) ([5128a23](https://github.com/chehhoo/good-scan/commit/5128a230b8c39c19bd8907574ae968a7ba366aa3))
* revert QR debounce to 400ms ([#106](https://github.com/chehhoo/good-scan/issues/106)) ([a9820f9](https://github.com/chehhoo/good-scan/commit/a9820f99dd475c95da4ed037b42958906f97c245))
