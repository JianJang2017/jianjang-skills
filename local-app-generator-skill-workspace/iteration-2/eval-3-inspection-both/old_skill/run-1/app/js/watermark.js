/*
 * 水印功能：在页面上显示用户名水印，可在系统设置中开关
 */
(function () {
  const App = (window.App = window.App || {});

  let watermarkDiv = null;
  let watermarkEnabled = true;

  // 生成水印内容
  function buildWatermarkContent(user) {
    if (!user) return '本地应用';
    return user.nickname || user.username;
  }

  // 创建水印画布
  function createWatermarkCanvas(text) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // 设置画布尺寸
    canvas.width = 200;
    canvas.height = 150;

    // 旋转画布
    ctx.rotate((-22 * Math.PI) / 180);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    return canvas.toDataURL();
  }

  // 渲染水印
  function render(user) {
    if (!watermarkEnabled) {
      remove();
      return;
    }

    const content = buildWatermarkContent(user);
    const dataUrl = createWatermarkCanvas(content);

    if (!watermarkDiv) {
      watermarkDiv = document.createElement('div');
      watermarkDiv.className = 'app-watermark';
      document.body.appendChild(watermarkDiv);
    }

    watermarkDiv.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 9999;
      background-image: url(${dataUrl});
      background-repeat: repeat;
    `;

    // 防止水印被删除或修改
    const observer = new MutationObserver(() => {
      if (!document.body.contains(watermarkDiv) || !watermarkDiv.style.backgroundImage) {
        render(user);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    if (watermarkDiv) {
      observer.observe(watermarkDiv, { attributes: true, attributeOldValue: true });
    }
  }

  // 移除水印
  function remove() {
    if (watermarkDiv && watermarkDiv.parentNode) {
      watermarkDiv.parentNode.removeChild(watermarkDiv);
      watermarkDiv = null;
    }
  }

  // 设置水印开关状态
  async function setEnabled(enabled) {
    watermarkEnabled = enabled;
    await App.DB.run(
      "INSERT OR REPLACE INTO sys_setting(setting_key, setting_value) VALUES('watermark_enabled', ?)",
      [enabled ? '1' : '0']
    );
    const user = App.Auth.current();
    if (enabled && user) {
      render(user);
    } else {
      remove();
    }
  }

  // 获取水印开关状态
  async function isEnabled() {
    const r = await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='watermark_enabled'");
    return r ? r.setting_value === '1' : true; // 默认开启
  }

  // 初始化水印
  async function init() {
    const enabled = await isEnabled();
    watermarkEnabled = enabled;
    const user = App.Auth.current();
    if (enabled && user) {
      render(user);
    }
  }

  App.Watermark = { render, remove, setEnabled, isEnabled, init };
})();
