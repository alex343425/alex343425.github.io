// Only used by the two character modals.
window.damageLink = function damageLink(item) {
  const id = item.img_name?.match(/^(\d+)\.(?:png|webp)$/i)?.[1];
  if (!id || item.sp_sort_for_search !== 4) return '';
  const level = item.skill_state?.startsWith('限突') ? 100 : 90;
  return '<a class="wiki-link-btn" href="./dmg_calculate/index.html?id=' +
    id + '&amp;level=' + level + '" target="_blank" rel="noopener noreferrer" title="本人帶隊，計算第三次昇華或限突出手">' +
    '傷害試算</a>';
};
