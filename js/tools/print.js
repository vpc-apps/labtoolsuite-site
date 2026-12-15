/* Print button for static printable pages (no inline script, so the CSP stays unchanged). */
(function () { var b = document.getElementById('printBtn'); if (b) b.onclick = function () { window.print(); }; })();
