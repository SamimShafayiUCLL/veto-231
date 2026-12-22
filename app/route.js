/* Runs before anything is drawn (the one script that is not deferred): marks a page that is opened on another part than the overview, so the
   overview's opening lines in index.html are not shown there for a moment. */
(function (root) {
  var h = String(root.location.hash || '').replace(/^#\/?/, '');
  if (h && !/^home(?:[?&/:=]|$)/i.test(h)) root.document.documentElement.classList.add('elsewhere');
})(window);
