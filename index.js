const CALIBRATION_STORAGE_KEY = 'simple-ruler:calibrations:v1';

Page({
  data: {
    windowWidth: 375,
    calibrationMinPx: 60,
    calibrationMaxPx: 327,
    calibrationGuidePx: 60,
    calibrationGuidePxText: '60.00',
    candidatePixelsPerMm: null,
    candidatePixelsPerMmText: '',
    pixelsPerMm: 0,
    pixelsPerMmText: '—',
    isCalibrated: false,
    isCalibrating: false,
    hasAdjustedGuide: false,
    referenceIndex: 0,
    referenceOptions: ['20 mm', '50 mm', '自定义'],
    customLength: '50',
    calibrationLength: 20,
    calibrationError: ''
  },

  onReady: function () {
    this.windowInfo = wx.getWindowInfo();
    this.deviceInfo = wx.getDeviceInfo();
    this.deviceKey = this.getDeviceKey(this.windowInfo, this.deviceInfo);
    this.setData({
      windowWidth: this.windowInfo.windowWidth,
      calibrationMaxPx: Math.max(60, this.windowInfo.windowWidth - 48)
    });
    this.restoreCalibration();
    this.initializeCanvas();
  },

  onResize: function () {
    if (!this.windowInfo) {
      return;
    }

    this.canvasRequestId = (this.canvasRequestId || 0) + 1;
    this.clearCanvas();
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      const windowInfo = wx.getWindowInfo();
      const deviceInfo = wx.getDeviceInfo();
      const deviceKey = this.getDeviceKey(windowInfo, deviceInfo);
      const displayChanged = deviceKey !== this.deviceKey;
      const calibrationMaxPx = Math.max(60, windowInfo.windowWidth - 48);
      const guidePixels = Math.min(calibrationMaxPx, Math.max(this.data.calibrationMinPx, this.data.calibrationGuidePx));
      const guideChanged = Math.abs(guidePixels - this.data.calibrationGuidePx) > 0.001;
      this.windowInfo = windowInfo;
      this.deviceInfo = deviceInfo;
      this.setData({
        windowWidth: windowInfo.windowWidth,
        calibrationMaxPx: calibrationMaxPx,
        calibrationGuidePx: guidePixels,
        calibrationGuidePxText: guidePixels.toFixed(2),
        hasAdjustedGuide: guideChanged ? false : this.data.hasAdjustedGuide,
        candidatePixelsPerMm: guideChanged ? null : this.data.candidatePixelsPerMm,
        candidatePixelsPerMmText: guideChanged ? '' : this.data.candidatePixelsPerMmText,
        calibrationError: guideChanged ? '' : this.data.calibrationError
      }, () => {
        if (displayChanged) {
          this.deviceKey = deviceKey;
          this.restoreCalibration(() => this.initializeCanvas());
        } else {
          this.initializeCanvas();
        }
      });
    }, 150);
  },

  initializeCanvas: function () {
    const requestId = (this.canvasRequestId || 0) + 1;
    this.canvasRequestId = requestId;
    const query = wx.createSelectorQuery();
    query.select('#ruler')
      .fields({ node: true, size: true })
      .exec((result) => {
        if (requestId !== this.canvasRequestId) {
          return;
        }

        const canvasNode = result && result[0] && result[0].node;
        if (!canvasNode || !result[0].width || !result[0].height) {
          wx.showToast({ title: '画布初始化失败', icon: 'none' });
          return;
        }

        this.canvas = canvasNode;
        this.context = canvasNode.getContext('2d');
        this.canvasSize = {
          width: result[0].width,
          height: result[0].height
        };
        this.resizeCanvas();
      });
  },

  getDeviceKey: function (windowInfo, deviceInfo) {
    const pixelRatio = windowInfo.pixelRatio;
    const physicalWidth = Math.round(windowInfo.screenWidth * pixelRatio);
    const physicalHeight = Math.round(windowInfo.screenHeight * pixelRatio);
    return [deviceInfo.brand, deviceInfo.model, deviceInfo.platform, physicalWidth, physicalHeight, pixelRatio].join('|');
  },

  getCalibrationProfiles: function () {
    try {
      const profiles = wx.getStorageSync(CALIBRATION_STORAGE_KEY);
      if (profiles === '' || profiles === null || profiles === undefined) {
        return {};
      }
      return typeof profiles === 'object' && !Array.isArray(profiles) ? profiles : null;
    } catch (error) {
      return null;
    }
  },

  restoreCalibration: function (callback) {
    const profiles = this.getCalibrationProfiles();
    const profile = profiles && profiles[this.deviceKey];
    const referenceLength = profile && profile.referenceLength;
    const guidePixels = profile && profile.guidePixels;
    const isValid = Boolean(profile && Number.isFinite(profile.pixelsPerMm) && profile.pixelsPerMm >= 1 && profile.pixelsPerMm <= 30 &&
      Number.isFinite(referenceLength) && referenceLength >= 10 && referenceLength <= 1000 && Number.isFinite(guidePixels) && guidePixels > 0 &&
      Math.abs(guidePixels - profile.pixelsPerMm * referenceLength) <= 0.02);
    const pixelsPerMm = isValid ? profile.pixelsPerMm : 0;

    this.setData({
      pixelsPerMm: pixelsPerMm,
      pixelsPerMmText: isValid ? pixelsPerMm.toFixed(3) : '—',
      isCalibrated: isValid,
      isCalibrating: false,
      hasAdjustedGuide: false,
      candidatePixelsPerMm: null,
      candidatePixelsPerMmText: '',
      calibrationError: ''
    }, () => {
      this.drawRuler();
      if (callback) {
        callback();
      }
    });
  },

  clearCanvas: function () {
    if (!this.canvas || !this.context) {
      return;
    }

    this.context.save();
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.fillStyle = '#fff8e6';
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.restore();
  },

  resizeCanvas: function () {
    if (!this.canvas || !this.context) {
      return;
    }

    const pixelRatio = this.windowInfo.pixelRatio;
    this.canvas.width = this.canvasSize.width * pixelRatio;
    this.canvas.height = this.canvasSize.height * pixelRatio;
    this.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    this.drawRuler();
  },

  drawRuler: function () {
    if (!this.context) {
      return;
    }

    const context = this.context;
    const width = this.canvasSize.width;
    const height = this.canvasSize.height;
    const isPreview = this.data.isCalibrating && this.data.candidatePixelsPerMm;
    const canDrawRuler = this.data.isCalibrated || Boolean(isPreview);
    const pixelsPerMm = isPreview || this.data.pixelsPerMm;

    context.clearRect(0, 0, width, height);
    context.fillStyle = '#fff8e6';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#3b2f1e';
    context.textBaseline = 'middle';

    if (!canDrawRuler) {
      context.font = '14px sans-serif';
      context.textAlign = 'center';
      context.fillText(this.data.isCalibrating ? '移动参考线后预览刻度' : '请先校准后测量', width / 2, height / 2);
      return;
    }

    const edge = 16;
    const majorTick = Math.min(16, pixelsPerMm * 2);
    const middleTick = Math.min(9, pixelsPerMm);
    const minorTick = Math.min(5, pixelsPerMm * 0.6);
    context.strokeStyle = '#3b2f1e';
    context.lineWidth = 1;
    context.font = '10px sans-serif';

    context.beginPath();
    context.moveTo(edge - 0.5, 0);
    context.lineTo(edge - 0.5, height);
    context.moveTo(width - edge + 0.5, 0);
    context.lineTo(width - edge + 0.5, height);
    context.stroke();

    for (let millimeter = 0; millimeter * pixelsPerMm <= height; millimeter++) {
      const y = millimeter * pixelsPerMm;
      const isMajor = millimeter % 10 === 0;
      const isMiddle = millimeter % 5 === 0;
      const tickLength = isMajor ? majorTick : isMiddle ? middleTick : minorTick;

      context.beginPath();
      context.moveTo(edge - 0.5, y);
      context.lineTo(edge + tickLength - 0.5, y);
      context.moveTo(width - edge + 0.5, y);
      context.lineTo(width - edge - tickLength + 0.5, y);
      context.stroke();

      if (isMajor) {
        context.textAlign = 'left';
        context.fillText(String(millimeter / 10), edge + majorTick + 5, y + 3.5);
        context.textAlign = 'right';
        context.fillText(String(millimeter / 10), width - edge - majorTick - 5, y + 3.5);
      }
    }
  },

  openCalibration: function () {
    const referenceLength = this.getReferenceLength(this.data.referenceIndex, this.data.customLength);
    const guidePixels = this.clampGuidePixels(this.data.pixelsPerMm * referenceLength);

    this.savedPixelsPerMm = this.data.pixelsPerMm;
    this.savedIsCalibrated = this.data.isCalibrated;
    this.setData({
      isCalibrating: true,
      hasAdjustedGuide: false,
      calibrationGuidePx: guidePixels,
      calibrationGuidePxText: guidePixels.toFixed(2),
      calibrationLength: referenceLength,
      candidatePixelsPerMm: null,
      candidatePixelsPerMmText: '',
      calibrationError: ''
    }, () => this.initializeCanvas());
  },

  cancelCalibration: function () {
    this.setData({
      pixelsPerMm: this.savedPixelsPerMm,
      isCalibrated: this.savedIsCalibrated,
      isCalibrating: false,
      hasAdjustedGuide: false,
      candidatePixelsPerMm: null,
      calibrationError: ''
    }, () => this.initializeCanvas());
  },

  onReferenceChange: function (event) {
    const referenceIndex = Number(event.detail.value);
    const referenceLength = this.getReferenceLength(referenceIndex, this.data.customLength);
    const previousLength = this.data.calibrationLength;
    const currentPixelsPerMm = this.data.candidatePixelsPerMm || this.data.pixelsPerMm ||
      this.data.calibrationGuidePx / previousLength;
    const desiredGuidePixels = currentPixelsPerMm * referenceLength;
    const guidePixels = this.clampGuidePixels(desiredGuidePixels);
    const outOfRange = Number.isFinite(desiredGuidePixels) &&
      (desiredGuidePixels < this.data.calibrationMinPx || desiredGuidePixels > this.data.calibrationMaxPx);

    this.setData({
      referenceIndex: referenceIndex,
      calibrationLength: referenceLength,
      calibrationGuidePx: guidePixels,
      calibrationGuidePxText: guidePixels.toFixed(2),
      hasAdjustedGuide: false,
      candidatePixelsPerMm: null,
      candidatePixelsPerMmText: '',
      calibrationError: outOfRange ? '当前比例下该参考长度超出屏幕，请选择更短参考物' : ''
    }, () => {
      this.updateCalibrationPreview();
      this.initializeCanvas();
    });
  },

  onCustomLengthInput: function (event) {
    this.setData({
      customLength: event.detail.value,
      calibrationLength: this.getReferenceLength(2, event.detail.value),
      hasAdjustedGuide: false,
      calibrationError: ''
    }, () => {
      this.updateCalibrationPreview();
      this.initializeCanvas();
    });
  },

  onGuideChange: function (event) {
    this.setGuidePixels(Number(event.detail.value));
  },

  nudgeGuide: function (event) {
    const step = Number(event.currentTarget.dataset.step);
    this.setGuidePixels(this.data.calibrationGuidePx + step);
  },

  setGuidePixels: function (value) {
    const guidePixels = this.clampGuidePixels(value);
    this.setData({
      calibrationGuidePx: guidePixels,
      calibrationGuidePxText: guidePixels.toFixed(2),
      hasAdjustedGuide: true,
      calibrationError: ''
    }, () => this.updateCalibrationPreview());
  },

  getReferenceLength: function (referenceIndex, customLength) {
    if (referenceIndex === 0) {
      return 20;
    }
    if (referenceIndex === 1) {
      return 50;
    }
    return Number(customLength);
  },

  clampGuidePixels: function (value) {
    if (!Number.isFinite(value)) {
      return this.data.calibrationGuidePx;
    }
    return Math.min(this.data.calibrationMaxPx, Math.max(this.data.calibrationMinPx, value));
  },

  updateCalibrationPreview: function () {
    const referenceLength = this.data.calibrationLength;
    const pixelsPerMm = this.data.calibrationGuidePx / referenceLength;
    const isValid = Number.isFinite(pixelsPerMm) && pixelsPerMm >= 1 && pixelsPerMm <= 30;

    this.setData({
      candidatePixelsPerMm: isValid ? pixelsPerMm : null,
      candidatePixelsPerMmText: isValid ? pixelsPerMm.toFixed(3) : ''
    });
    this.drawRuler();
  },

  applyCalibration: function () {
    const referenceLength = this.data.calibrationLength;
    const pixelsPerMm = this.data.calibrationGuidePx / referenceLength;
    let error = '';

    if (!Number.isFinite(referenceLength) || referenceLength < 10 || referenceLength > 1000) {
      error = '请输入 10–1000 mm 的真实参考长度';
    } else if (!this.data.hasAdjustedGuide) {
      error = '请先移动滑块，让参考物两端与参考线重合';
    } else if (!Number.isFinite(pixelsPerMm) || pixelsPerMm < 1 || pixelsPerMm > 30) {
      error = '当前参考线放不下这个长度，请缩短参考物或参考长度';
    }

    if (error) {
      this.setData({ calibrationError: error }, () => this.initializeCanvas());
      return;
    }

    const profiles = this.getCalibrationProfiles();
    if (!profiles) {
      this.setData({ calibrationError: '读取校准记录失败，请重试' }, () => this.initializeCanvas());
      return;
    }

    profiles[this.deviceKey] = {
      pixelsPerMm: pixelsPerMm,
      referenceLength: referenceLength,
      guidePixels: this.data.calibrationGuidePx,
      updatedAt: Date.now()
    };

    try {
      wx.setStorageSync(CALIBRATION_STORAGE_KEY, profiles);
    } catch (error) {
      this.setData({ calibrationError: '校准保存失败，请检查微信存储空间后重试' }, () => this.initializeCanvas());
      return;
    }

    this.setData({
      pixelsPerMm: pixelsPerMm,
      pixelsPerMmText: pixelsPerMm.toFixed(3),
      isCalibrated: true,
      isCalibrating: false,
      hasAdjustedGuide: false,
      candidatePixelsPerMm: null,
      candidatePixelsPerMmText: '',
      calibrationError: ''
    }, () => {
      this.initializeCanvas();
      wx.showToast({ title: '校准完成', icon: 'success' });
    });
  },

  formatCalibrationTime: function (timestamp) {
    if (!Number.isFinite(timestamp) || timestamp <= 0) {
      return '未知';
    }
    const date = new Date(timestamp);
    const pad = (value) => value < 10 ? `0${value}` : String(value);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  },

  copyCalibrationReport: function () {
    const profiles = this.getCalibrationProfiles();
    const profile = profiles && profiles[this.deviceKey];
    if (!profile || !this.data.isCalibrated || profile.pixelsPerMm !== this.data.pixelsPerMm) {
      wx.showToast({ title: '请先完成并保存校准', icon: 'none' });
      return;
    }

    const report = [
      '简单尺子校准记录',
      `设备：${this.deviceInfo.brand} ${this.deviceInfo.model}`,
      `系统：${this.deviceInfo.system} / ${this.deviceInfo.platform}`,
      `屏幕：${this.windowInfo.screenWidth}×${this.windowInfo.screenHeight}，DPR ${this.windowInfo.pixelRatio}`,
      `窗口：${this.windowInfo.windowWidth}×${this.windowInfo.windowHeight}`,
      `每毫米：${profile.pixelsPerMm.toFixed(4)} px`,
      `校准参考：${profile.referenceLength} mm / ${profile.guidePixels.toFixed(2)} px`,
      `校准时间：${this.formatCalibrationTime(profile.updatedAt)}`
    ].join('\n');

    wx.setClipboardData({
      data: report,
      success: () => wx.showToast({ title: '校准记录已复制', icon: 'success' }),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' })
    });
  }
});
