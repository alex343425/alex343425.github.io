document.addEventListener("DOMContentLoaded", function () {
  const dataSource = 'data_cheerleading.json';
  let dataCache = [];
  let currentFilteredData = []; // 用於保存當前過濾後的資料，給 Modal 根據 index 讀取
  let activeModalData = null;
  let modalRequestId = 0;
  const languageControl = createSkillLanguageControl({
    container: document.getElementById('skillTranslationControls'),
    label: '切換角色詳細資料的日文／繁體中文',
    onChange: () => { if (activeModalData) renderModalTables(activeModalData); }
  });

  // 讀取資料
  function loadData() {
    fetch(dataSource)
      .then(response => response.json())
      .then(data => {
        dataCache = data;
        languageControl.setReady();
        filterAndRender();
        setupFilters();
        setupModal(); // 初始化 Modal 事件
      })
      .catch(error => console.error('Error fetching data:', error));
  }

  // 設定 Modal 開關事件
  function setupModal() {
    const modal = document.getElementById("charModal");
    const span = document.getElementsByClassName("close")[0];

    span.onclick = function() {
        modal.style.display = "none";
    }
    window.onclick = function(event) {
        if (event.target == modal) {
            modal.style.display = "none";
        }
    }
  }

  // 根據文字內容回傳對應的底色
  function getBgColor(text) {
    if (text.indexOf('橘') !== -1) return 'orange';
    if (text.indexOf('藍') !== -1) return 'lightskyblue';
    if (text.indexOf('紫') !== -1) return 'mediumpurple';
    if (text.indexOf('粉') !== -1) return 'pink';
    if (text.indexOf('綠') !== -1) return 'lightgreen';
    return '';
  }

  // 渲染表格資料
  function renderTable(data) {
    currentFilteredData = data; // 記錄當下顯示的資料
    const tableBody = document.getElementById('tableBody');
    tableBody.innerHTML = '';
    
    data.forEach((item, index) => {
      const permanentDisplay = (item.permanent_skill_up === 1) ? "✔" : "";
      
      const additionalInfo = item.sp_sort ? `<br>${item.sp_sort}` : '';
      let imgCellContent = '';
      
      if (item.img_name) {
        imgCellContent = `
            <a href="javascript:void(0)" class="char-link" onclick="openCharModal(${index})">
                <img src="img/${item.img_name}" alt="${item.skill_char}" loading="lazy" height="70" onerror="this.src='img/0.png';">
            </a><br>
            <a href="javascript:void(0)" class="char-link" onclick="openCharModal(${index})">${item.skill_char}</a>
            ${additionalInfo}
        `;
      } else {
        imgCellContent = `<a href="javascript:void(0)" class="char-link" onclick="openCharModal(${index})">${item.skill_char}</a>${additionalInfo}`;
      }
      
      // 根據內容決定底色
      const sourceSkillBg = getBgColor(item.source_skill);
      const slot1Bg = getBgColor(item.slot1);
      const slot2Bg = getBgColor(item.slot2);
      const slot3Bg = getBgColor(item.slot3);

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${imgCellContent}</td>
        <td>${item.char_em}</td>
        <td>${item.char_wep}</td>
        <td style="${sourceSkillBg ? 'background-color:' + sourceSkillBg + ';' : ''}">${item.source_skill}</td>
        <td style="${slot1Bg ? 'background-color:' + slot1Bg + ';' : ''}">${item.slot1}</td>
        <td style="${slot2Bg ? 'background-color:' + slot2Bg + ';' : ''}">${item.slot2}</td>
        <td style="${slot3Bg ? 'background-color:' + slot3Bg + ';' : ''}">${item.slot3}</td>
        <td>${permanentDisplay}</td>
      `;
      tableBody.appendChild(tr);
    });
  }

// 修改或新增 openCharModal 函式
  window.openCharModal = function(index) {
      const item = currentFilteredData[index];
      if (!item) return;
      const requestId = ++modalRequestId;
      activeModalData = null;

      const modalHeader = document.getElementById("modalHeader");
      const modalBody = document.getElementById("modalBody");
      const modal = document.getElementById("charModal");

      // 1. 設置 Header (配合啦啦隊頁面欄位，優先使用 item.char_name 或 item.skill_char)
      let charName = item.char_name || item.skill_char || "未知角色";
      let imgHtml = item.img_name ? `<img src="img/${item.img_name}" alt="${charName}" height="100" style="border-radius:8px;" onerror="this.src='img/0.png';">` : '';
      let wikiLink = `https://otogi.wikiru.jp/index.php?${charName}`;
      
      modalHeader.innerHTML = `
          <div class="modal-header-img">${imgHtml}</div>
          <div class="modal-header-info">
              <h2>${charName}</h2>
              <div>
                  <span class="tag">屬性: ${item.char_em || ''}</span>
                  <span class="tag">武器: ${item.char_wep || ''}</span>
              </div>
              <a href="${wikiLink}" target="_blank" class="wiki-link-btn">前往 Wiki 頁面</a>
          </div>
      `;

      // 2. 顯示 Modal 並顯示載入中
      modalBody.innerHTML = '<p>載入資料中...</p>';
      modal.style.display = "block";

      // 3. 讀取 JSON 並分析檔名
      if (!item.img_name) {
          modalBody.innerHTML = '<p>此角色無圖片資料。</p>';
          return;
      }
      
      let baseIdStr = item.img_name.split('.')[0];
      let jsonFileName = baseIdStr + '.json';
      
      fetch(`./charjson/${jsonFileName}`)
          .then(res => {
              if (!res.ok) throw new Error('Network response was not ok');
              return res.json();
          })
          .then(charData => {
              if (requestId !== modalRequestId) return;
              activeModalData = charData;
              // 執行原本啦啦隊頁面的表格渲染函式 (請確認名稱是否為 renderModalTables)
              if (typeof renderModalTables === 'function') {
                  renderModalTables(charData);
              }
              
              // 4. 新增：表格渲染完成後，附加角色立繪圖片
              appendImagesToModal(baseIdStr);
          })
          .catch(err => {
              if (requestId !== modalRequestId) return;
              console.error("Fetch error:", err);
              modalBody.innerHTML = '<p style="color:red;">找不到該角色的詳細資料檔 (JSON)。</p>';
          });
  };

  // 新增：立繪圖片倒序高效檢查與附加功能
  async function appendImagesToModal(baseIdStr) {
      const modalBody = document.getElementById("modalBody");
      
      // 建立圖片的容器
      let imageContainer = document.createElement('div');
      imageContainer.className = 'modal-character-images';
      imageContainer.style.textAlign = 'center';
      imageContainer.style.marginTop = '30px';
      imageContainer.style.borderTop = '2px solid #eee';
      imageContainer.style.paddingTop = '20px';

      // 第一張圖使用同名的 WebP 檔
      let img1 = document.createElement('img');
      img1.src = `./charimg/${baseIdStr}.webp`;
      img1.style.maxWidth = '100%';
      img1.style.display = 'block';
      img1.style.margin = '0 auto 15px auto';
      img1.style.borderRadius = '8px';
      img1.setAttribute('loading', 'lazy'); // 啟用延遲加載優化
      imageContainer.appendChild(img1);

      modalBody.appendChild(imageContainer);

      // 解析檔名前綴與個位數
      let prefix = baseIdStr.slice(0, -1);
      let lastDigit = parseInt(baseIdStr.slice(-1));

      // 如果個位數小於 5，則從 5 往回檢查有無第二張圖
      if (!isNaN(lastDigit) && lastDigit < 5) {
          for (let i = 5; i > lastDigit; i--) {
              let testUrl = `./charimg/${prefix}${i}.webp`;
              
              // 透過 Image 物件非同步驗證圖片是否存在
              let exists = await new Promise(resolve => {
                  let img = new Image();
                  img.onload = () => resolve(true);
                  img.onerror = () => resolve(false);
                  img.src = testUrl;
              });

              if (exists) {
                  let img2 = document.createElement('img');
                  img2.src = testUrl;
                  img2.style.maxWidth = '100%';
                  img2.style.display = 'block';
                  img2.style.margin = '0 auto 15px auto';
                  img2.style.borderRadius = '8px';
                  img2.setAttribute('loading', 'lazy');
                  imageContainer.appendChild(img2);
                  break; // 找到第二張就立即停止後續檢查
              }
          }
      }
  }

  // 生成 Modal 內的表格
  function renderModalTables(data) {
    const modalBody = document.getElementById("modalBody");
    const images = modalBody.querySelector('.modal-character-images');
    let html = '';

    // Helper function
    const createTable = (items, headers, rowMapper) => {
        if (!items || items.length === 0) return '<p>無資料</p>';
        let thead = headers.map(h => `<th>${h}</th>`).join('');
        let tbody = items.map(rowMapper).join('');
        return `
            <table class="modal-table">
                <thead><tr>${thead}</tr></thead>
                <tbody>${tbody}</tbody>
            </table>
        `;
    };

    // 1. Skill 表格
    if (data.skill && data.skill.length > 0) {
        html += '<div class="section-title">固有技能 (Skills)</div>';
        html += createTable(
            data.skill, 
            ['技能名', '種類', '狀態', '描述'], 
            s => `<tr>
                    <td style="width:20%">${s.skill_name}</td>
                    <td style="width:10%; text-align:center;">${s.skill_type}</td>
                    <td style="width:10%; text-align:center;">${s.skill_state}</td>
                    <td>${languageControl.display(s.description)}</td>
                </tr>`
        );
    }

    // 2. LS 表格
    if (data.ls && data.ls.length > 0) {
        html += '<div class="section-title">隊長技能 (Leader Skills)</div>';
        html += createTable(
            data.ls, 
            ['技能名', '描述'], 
            l => `<tr>
                    <td style="width:25%">${l.skill_name}</td>
                    <td>${languageControl.display(l.description, true)}</td>
                </tr>`
        );
    }

    // 3. Wep 表格
    if (data.wep && data.wep.length > 0) {
        html += '<div class="section-title">專武技能 (Weapon Skills)</div>';
        html += createTable(
            data.wep, 
            ['技能名', '描述'], 
            w => `<tr>
                    <td style="width:25%">${w.skill_name}</td>
                    <td>${languageControl.display(w.description)}</td>
                </tr>`
        );
    }

    // 4. Acc 表格
    if (data.acc && data.acc.length > 0) {
        html += '<div class="section-title">飾品 (Accessories)</div>';
        html += createTable(
            data.acc, 
            ['名稱', '描述'], 
            a => `<tr>
                    <td style="width:25%">${a.skill_name}</td>
                    <td>${languageControl.display(a.description)}</td>
                </tr>`
        );
    }

    if (html === '') html = '<p>此檔案中沒有技能資料。</p>';
    modalBody.innerHTML = html;
    if (images) modalBody.appendChild(images);
  }

  // 根據所有篩選條件過濾與排序資料
  function filterAndRender() {
    const selectedCharEm = Array.from(document.querySelectorAll('.char-em-filter:checked')).map(el => el.value);
    const selectedCharWep = Array.from(document.querySelectorAll('.char-wep-filter:checked')).map(el => el.value);
    const selectedCharSource = Array.from(document.querySelectorAll('.char_source_filter:checked')).map(el => parseInt(el.value));
    
    const selectedSkillColor = Array.from(document.querySelectorAll('.skill_color_filter:checked')).map(el => el.value);
    const selectedSkillBreak = Array.from(document.querySelectorAll('.skill-break-filter:checked'));
    
    const permanentFilter = document.querySelector('input[name="permanent_filter"]:checked').value;
    const awakeFilter = document.querySelector('input[name="awake_filter"]:checked').value;
    const sortOption = document.querySelector('input[name="sort_option"]:checked').value;
    
    let filteredData = dataCache.filter(item => {
      const matchEm = item.char_em === '全' || selectedCharEm.length === 0 || selectedCharEm.includes(item.char_em);	  
      const matchWep = selectedCharWep.length === 0 || selectedCharWep.includes(item.char_wep);
      const matchRoleSource = selectedCharSource.length === 0 || selectedCharSource.includes(item.sp_sort_for_search);
      const matchSkillColor = selectedSkillColor.length === 0 || selectedSkillColor.includes(item.source_skill);
      
      let matchSkillBreak = true;
      selectedSkillBreak.forEach(checkbox => {
        const field = checkbox.getAttribute('data-field');
        const threshold = parseInt(checkbox.getAttribute('data-threshold'));
        if (!(item[field] >= threshold)) {
          matchSkillBreak = false;
        }
      });
      
	  let matchPermanent = true;
	  if (permanentFilter === "1") {
		matchPermanent = item.permanent_skill_up >= 1;
	  }

	  let matchAwake = true;
	  if (awakeFilter === "1") {
		matchAwake = item.awake !== undefined && item.awake >= 1;
	  } else if (awakeFilter === "2") {
		matchAwake = item.awake !== undefined && item.awake >= 2;
	  }

	  return matchEm && matchWep && matchRoleSource && matchSkillColor && matchSkillBreak && matchPermanent && matchAwake;
	});
    
    if (sortOption === "hp") {
      filteredData.sort((a, b) => b.hp - a.hp);
    } else if (sortOption === "def") {
      filteredData.sort((a, b) => b.def - a.def);
    }
    
    renderTable(filteredData);
  }

  // 設定所有篩選與排序事件
  function setupFilters() {
    document.querySelectorAll('.char-em-filter').forEach(checkbox => {
      checkbox.addEventListener('change', filterAndRender);
    });
    document.querySelectorAll('.char-wep-filter').forEach(checkbox => {
      checkbox.addEventListener('change', filterAndRender);
    });
    document.querySelectorAll('.char_source_filter').forEach(checkbox => {
      checkbox.addEventListener('change', filterAndRender);
    });
    document.querySelectorAll('.skill_color_filter').forEach(checkbox => {
      checkbox.addEventListener('change', filterAndRender);
    });
    document.querySelectorAll('.skill-break-filter').forEach(checkbox => {
      checkbox.addEventListener('change', filterAndRender);
    });
	document.querySelectorAll('input[name="awake_filter"]').forEach(radio => {
	  radio.addEventListener('change', filterAndRender);
	});
    document.querySelectorAll('input[name="permanent_filter"]').forEach(radio => {
      radio.addEventListener('change', filterAndRender);
    });
    document.querySelectorAll('input[name="sort_option"]').forEach(radio => {
      radio.addEventListener('change', filterAndRender);
    });
    document.getElementById('resetButton').addEventListener('click', function () {
      document.querySelectorAll('input[type="checkbox"]').forEach(checkbox => {
        checkbox.checked = false;
      });
      document.querySelector('input[name="permanent_filter"][value="0"]').checked = true;
      document.querySelector('input[name="sort_option"][value="default"]').checked = true;
      renderTable(dataCache);
    });
  }

  loadData();
});
