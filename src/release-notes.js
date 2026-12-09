// Update the version and these user-facing notes together for each release.
export const RELEASE = {
  version: '0.10.0',
  title: '新增成片命名与压缩',
  date: '2026-12-09',
  features: [
    { title: '独立的成片队列', description: '在「视频命名与压缩」中选择模板 T 和情绪 E，逐条识别文件名标签、时长和尺寸。画面要素 C 可用 Chrome 本地模型中英互译。' },
    { title: '压缩后下载', description: '选择压缩预设后输出 H.264 MP4，可逐条下载，也可将成片打包为 ZIP。' },
    { title: '字幕预览自动暂停', description: '离开自动字幕页时，正在播放的预览会暂停。' },
  ],
};
