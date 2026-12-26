/* Cap capd 管理台中文界面层（运行时 DOM 翻译，不改官方镜像与后端）。
 * 由 /__zh/zh.js 同源提供；capd 的 CSP 允许 'self' 脚本。
 * 关闭方式：localStorage.setItem('capd_lang','en') 后刷新；恢复：removeItem('capd_lang')。
 */
(() => {
  'use strict';
  try {
    if (localStorage.getItem('capd_lang') === 'en') return;
  } catch {}
  if (window.__capdZhLoaded) return;
  window.__capdZhLoaded = true;

  const DICT = {
    // ---------- 导航 / 通用 ----------
    'Overview': '概览',
    'Events': '事件',
    'Protection': '防护',
    'Key settings': '密钥设置',
    'Project settings': '项目设置',
    'Instance settings': '实例设置',
    'API and MCP': 'API 与 MCP',
    'Docs': '文档',
    'Key': '密钥',
    'Project': '项目',
    'Projects': '项目',
    'Settings': '设置',
    'Audit log': '审计日志',
    'Gate': '验证页',
    'Accounts': '账户',
    'Account settings': '账户设置',
    'Insights': '洞察',
    'Explore': '探索',
    'Users': '用户',
    'Review': '审核',
    'Devices': '设备',
    'Clusters': '集群',
    'Signals': '信号',
    'Lists': '列表',
    'Rules': '规则',
    'History': '历史',
    'Webhooks': 'Webhook',
    'Feeds and syncing': '订阅源与同步',
    'Features': '功能',
    'Sign-in': '登录',
    'General': '常规',
    'Access': '访问',
    'Install': '安装',
    'Danger zone': '危险操作',
    'Data and location': '数据与位置',
    'Network': '网络',
    'Appearance': '外观',
    'Account protection': '账户保护',
    'Share links': '分享链接',
    'Site keys': '站点密钥',
    'Saved views': '已保存视图',
    'Account data': '账户数据',
    'Custom signals': '自定义信号',
    'Metrics': '指标',
    'Connectors': '连接器',
    'Account activity': '账户活动',
    'Settings sections': '设置分区',
    'Notifications': '通知',
    'Main': '主内容',
    'Skip to content': '跳到正文',
    'Open menu': '打开菜单',
    'Close sidebar': '收起侧栏',
    'Open storage settings': '打开存储设置',
    'Search keys, settings and events': '搜索密钥、设置和事件',
    'Settings file': '设置文件',
    'Backup': '备份',
    'Updates': '更新',
    'About': '关于',
    'Theme': '主题',
    'Light': '浅色',
    'Dark': '深色',
    'System': '跟随系统',
    'Server language': '服务器语言',
    'Sign out': '退出登录',
    'Sign out other browsers': '退出其他浏览器',
    'This browser': '当前浏览器',
    'Signed-in browsers': '已登录的浏览器',
    'Last active': '最近活跃',
    'Signs out': '退出时间',
    'Signed in': '登录时间',
    'Secrets won\'t get exported.': 'Secret 不会被导出。',
    'Experimental beta': '实验性 Beta',
    'Documentation': '文档',

    // ---------- 登录页 ----------
    'Sign in': '登录',
    'Sign in to Cap': '登录 Cap',
    'Use your server\'s admin key to continue.': '使用服务器管理密钥继续。',
    'Admin key': '管理密钥',
    'Sign in through your proxy': '通过代理登录',
    'Enter your admin key to sign in.': '请输入管理密钥登录。',
    'That admin key isn\'t right. Check it and try again.': '管理密钥不正确，请检查后重试。',
    'Checking sign-in': '正在检查登录状态',
    'What is this server?': '这是什么服务器？',
    'Report an issue': '报告问题',
    'Turn on JavaScript to sign in to Cap.': '请启用 JavaScript 以登录 Cap。',
    'Cap signs with a new secret from now on, so update your server right after.': 'Cap 此后将使用新 Secret 签名，请随后立即更新服务器。',
    'Your server can\'t verify tokens until it has the new one.': '在更新之前，服务器校验令牌会失败。',

    // ---------- 概览 ----------
    'in the last hour': '最近 1 小时',
    'Past 7 days': '过去 7 天',
    'Past day': '过去 24 小时',
    'Past 30 days': '过去 30 天',
    'Past 90 days': '过去 90 天',
    'Past year': '过去一年',
    'Past hour': '过去 1 小时',
    'Challenges': '挑战',
    'Up': '上升',
    'Down': '下降',
    'New': '新增',
    'Allowed': '已放行',
    'Flagged': '已标记',
    'Blocked': '已拦截',
    'No earlier data': '无更早数据',
    'Failed': '失败',
    'Solve time': '解题耗时',
    'Click to view these events': '点击查看这些事件',
    'visitors': '访客',
    'Compare with previous': '与上一周期对比',
    'View challenges': '查看挑战',
    'Traffic': '流量',
    'Block rate': '拦截率',
    'Change': '变化',
    'Where traffic comes from': '流量来源',
    'Turn on visitor location to see countries and networks.': '开启访客位置后即可查看国家和网络分布。',
    'Set up visitor location': '设置访客位置',
    'Risk flags': '风险标记',
    'AI agents': 'AI 智能体',
    'AI agent': 'AI 智能体',
    'Failure reasons': '失败原因',
    'Signal': '信号',
    'Languages': '语言',
    'Countries': '国家',
    'Networks': '网络',
    'Language': '语言',
    'Browsers': '浏览器',
    'Systems': '系统',
    'Websites': '网站',
    'Browser': '浏览器',
    'Non-browser': '非浏览器',
    'Other': '其他',
    'Funnel': '漏斗',
    'Busy hours': '高峰时段',
    'Risk scores': '风险评分',
    'Solve times': '解题耗时',
    'Challenges requested': '已请求挑战',
    'Challenges issued': '已签发挑战',
    'Left without solving': '未解题即离开',
    'Failed the check': '校验失败',
    'Solved': '已解题',
    'Token never checked by your server': '令牌未被服务器校验',
    'Verified by your server': '已由服务器校验',
    'Insight': '洞察',
    'Chart metric': '图表指标',
    'Legend': '图例',
    'Map metric': '地图指标',
    'Threats': '威胁',
    'Sort by blocked': '按拦截数排序',
    'Sort by events': '按事件数排序',
    'Locations': '位置',
    'Clients': '客户端',
    'Show events from the last hour': '显示最近 1 小时的事件',
    'Time range: Past 7 days': '时间范围：过去 7 天',
    'Time range: Past day': '时间范围：过去 24 小时',
    'Notifications': '通知',

    // ---------- 风险标记说明 ----------
    'ua_header_mismatch': 'UA 与请求头不匹配',
    'A DevTools protocol client is attached': '检测到已连接 DevTools 协议客户端',
    'Headless token in the user agent or client hints': 'User-Agent 或客户端提示中含有 Headless 标识',
    'The window is larger than the screen': '窗口尺寸大于屏幕',
    'WebGL renders in software, as on a VM or a server with no GPU': 'WebGL 使用软件渲染（类似虚拟机或无 GPU 的服务器）',
    'attachShadow was replaced by a script': 'attachShadow 被脚本替换',
    'Headless browser detection': 'Headless 浏览器检测',
    'automation_globals': '自动化全局变量',

    // ---------- 事件页 ----------
    'Live': '实时',
    'Search events': '搜索事件',
    'All': '全部',
    'Rate limited': '已限流',
    'View by': '视图',
    'View by List': '视图：列表',
    'List': '列表',
    'Challenge issued': '已签发挑战',
    'Verified': '已校验',
    'Time': '时间',
    'Decision': '决策',
    'Risk': '风险',
    'Event': '事件',
    'Visitor': '访客',
    'Challenge solved': '挑战已解出',
    'Issued': '已签发',
    'Not solved': '未解出',
    'Challenge expired': '挑战已过期',
    'Solved and verified': '已解出并校验',
    'Invalid challenge token': '挑战令牌无效',
    'Malformed solutions': '解答格式错误',
    'Solve': '解题',
    'Previous': '上一页',
    'Next': '下一页',
    'Live updates and time range': '实时更新与时间范围',
    'Show new events as they come in': '有新事件时实时显示',
    'Search, or filter with outcome:block': '搜索，或使用 outcome:block 过滤',
    'Outcome': '结果',
    'More options': '更多选项',
    'Search fields': '搜索字段',
    'No events yet': '暂无事件',
    'No events in this range': '此时间范围内没有事件',
    'Loading events': '正在加载事件',
    'Loading the event': '正在加载事件详情',
    'Failed solves': '失败的解题',
    'Event ID': '事件 ID',
    'Event id': '事件 ID',
    'Event name': '事件名称',
    'About the request': '关于请求',
    'About the solve': '关于解题',
    'About the account': '关于账户',
    'Location and network': '位置与网络',
    'What happened': '发生了什么',
    'More fields': '更多字段',
    'No results': '无结果',
    'Clear filters': '清除筛选',
    'Add filter': '添加筛选',
    'Search settings': '搜索设置',
    'Search checks': '搜索检查',
    'Filter tools and operations': '筛选工具和操作',
    'Clear search': '清除搜索',
    'Add metric': '添加指标',
    'Add signal': '添加信号',
    'Add a condition': '添加条件',
    'Add another condition': '再添加一个条件',
    'Add entries': '添加条目',
    'Add to list': '添加到列表',
    'Add to a list': '添加到列表',
    'Mark safe': '标记为安全',
    'Marked safe': '已标记为安全',
    'Block': '拦截',
    'Block device': '拦截设备',
    'Block this IP': '拦截此 IP',
    'Block a network': '拦截网络',
    'Block entities': '拦截实体',
    'Unblock': '解除拦截',
    'Allow': '放行',
    'Flag': '标记',
    'Try again': '重试',
    'Cancel': '取消',
    'Save changes': '保存更改',
    'Saved': '已保存',
    'Saving': '保存中',
    'Copy': '复制',
    'Copied': '已复制',
    'Done': '完成',
    'Discard': '放弃',
    'Delete': '删除',
    'Edit': '编辑',
    'Refresh': '刷新',
    'Export': '导出',
    'Import': '导入',
    'Undo': '撤销',
    'Show': '显示',
    'Hide': '隐藏',
    'Search': '搜索',
    'Loading': '加载中',
    'Loading chart': '正在加载图表',
    'Working': '运行中',
    'Active': '活跃',
    'Name': '名称',
    'Value': '值',
    'Action': '操作',
    'Actions': '操作',
    'Check': '检查',
    'Checks': '检查',
    'Note': '备注',
    'Reason': '原因',
    'Token': '令牌',
    'Couldn\'t load events': '加载事件失败',
    'Couldn\'t load this page': '页面加载失败',
    'Couldn\'t save this signal': '保存信号失败',
    'Couldn\'t load metrics': '加载指标失败',
    'Couldn\'t load lists': '加载列表失败',
    'Couldn\'t load blocked entries': '加载拦截条目失败',
    'Couldn\'t load the review queue': '加载审核队列失败',
    'Couldn\'t delete the list': '删除列表失败',
    'Couldn\'t delete the project': '删除项目失败',
    'Couldn\'t create the list': '创建列表失败',
    'Couldn\'t remove it': '移除失败',
    'Couldn\'t revoke it': '撤销失败',
    'Couldn\'t rotate the secret': '轮换 Secret 失败',
    'Couldn\'t sign out that browser': '退出该浏览器失败',
    'The server didn\'t answer': '服务器未响应',
    'No rules yet': '暂无规则',
    'No API keys yet': '暂无 API 密钥',
    'No change': '无变化',
    'No changes yet': '暂无变更',
    'No hits': '无命中',
    'No location data in this period': '此时间段内没有位置数据',
    'No network data in this period': '此时间段内没有网络数据',
    'No account attacks': '没有账户攻击',
    'No email synced': '未同步邮箱',
    'No proxy': '无代理',
    'Never': '永不',
    'Forever': '永久',
    'Off': '关闭',
    'Sort by events': '按事件数排序',
    'Search by email or label': '按邮箱或标签搜索',
    'Search, or filter with': '搜索，或过滤',
    'Show older changes': '显示更早的变更',
    'Show fewer': '收起',
    'Show all templates': '显示全部模板',
    'Show all users': '显示全部用户',
    'Show as list': '以列表显示',
    'Show code': '显示代码',
    'Show the past 90 days': '显示过去 90 天',
    'Show the 2 events in this solve': '显示本次解题的 2 个事件',
    'Previous': '上一页',
    'Pagination': '分页',
    'Select this event': '选择此事件',
    'Select every event on this page': '选择本页所有事件',
    'Clear selection': '清除选择',
    'Clear the selection': '清除选择',
    'Undo review decision': '撤销审核决定',
    'View allowed solves': '查看已放行的解题',
    'View events': '查看事件',
    'What changed': '变更内容',
    'When': '时间',
    'Where': '位置',
    'Who': '对象',
    'Country': '国家',
    'Region': '地区',
    'City': '城市',
    'ISP': '运营商',
    'ASN': 'ASN',
    'Operating system': '操作系统',
    'User agent': 'User-Agent',
    'Device type': '设备类型',
    'Unknown browser': '未知浏览器',
    'Unknown user': '未知用户',
    'Unknown account': '未知账户',
    'Unknown': '未知',
    'Last seen': '最近出现',
    'Connected from': '连接来源',
    'Most events': '事件最多',
    'Most users': '用户最多',
    'Most IPs': 'IP 最多',
    'Most devices': '设备最多',
    'Highest risk': '风险最高',
    'Newest': '最新',
    'By name': '按名称',
    'All devices': '全部设备',
    'All projects': '全部项目',
    'All time': '全部时间',
    'All events': '全部事件',
    'All allowed': '全部已放行',
    'All changes': '全部变更',
    'All clusters': '全部集群',
    'All signals': '全部信号',
    'All users': '全部用户',
    'Any list': '任意列表',
    'Every kind': '全部类型',
    'Every event': '全部事件',
    'No proxy': '无代理',
    'Tor': 'Tor',
    'VPN': 'VPN',
    'Proxy': '代理',
    'Datacenter networks': '数据中心网络',
    'Credential stuffing': '撞库攻击',
    'Password spray': '密码喷洒',
    'Email checks': '邮箱检查',
    'Email change': '邮箱变更',
    'Password change': '密码变更',
    'Password reset': '密码重置',
    'Phone change': '手机号变更',
    'Two-factor change': '双因素变更',
    'Linked sign-in': '关联登录',
    'Account recovery': '账户找回',
    'Account action': '账户操作',
    'Login': '登录',
    'Logins': '登录',
    'Log in': '登录',
    'Logged in': '已登录',
    'Logout': '退出登录',
    'Failed logins': '失败登录',
    'Signups': '注册',
    'Signup': '注册',
    'Attempts': '尝试次数',
    'Bot score': '机器人评分',
    'Abuse score': '滥用评分',
    'Takeover score': '账户接管评分',
    'Risk score from 0 to 100': '风险评分（0–100）',
    'How likely this came from automation': '来自自动化工具的可能性',
    'How likely this is fake or abusive account use': '属于虚假或滥用账户行为的可能性',
    'How likely this is someone taking over the account': '属于账户被他人接管的可能性',
    'Why these scores': '评分依据',
    'Bot verdict': '机器人判定',
    'Owner proved with a second factor': '所有者已通过第二因素验证',
    'High impact': '高影响',
    'Medium impact': '中影响',
    'Low impact': '低影响',
    'High': '高',
    'Medium': '中',
    'Low': '低',
    'Elevated': '升高',
    'Sensitive changes': '敏感变更',
    'Recovery code': '恢复码',
    'Security key': '安全密钥',
    'Authenticator app': '身份验证器应用',
    'Application token': '应用令牌',
    'Passkey': '通行密钥',
    'Push approval': '推送批准',
    'Magic link': '魔法链接',
    'Magic link request': '魔法链接请求',
    'Email code': '邮箱验证码',
    'SMS code': '短信验证码',
    'Access token': '访问令牌',
    'Single sign-on': '单点登录',
    'Linked sign-in': '关联登录',
    'Code request': '验证码请求',
    'Code limits': '验证码限制',
    'Email domain takes no mail': '邮箱域名不接收邮件',
    'Fraudulent email domain': '欺诈性邮箱域名',
    'Disposable email domain': '一次性邮箱域名',
    'Generated-looking email': '疑似生成的邮箱',
    'Invalid email': '无效邮箱',
    'Low-quality email': '低质量邮箱',
    'Plus tag or Gmail dots': '加号标签或 Gmail 点号',
    'Relay or masked email': '中继或掩码邮箱',
    'Aliases of one mailbox': '同一邮箱的别名',
    'Shared by several users, and nothing unusual': '多个用户共用，未见异常',
    'Shared by several users, and some of their activity is unusual': '多个用户共用，其中部分活动异常',
    'New device, country, ISP or operating system, or impossible travel': '新设备、国家、运营商或操作系统，或不可能的地理位置变化',
    'User and device': '用户与设备',
    'Users on this device': '使用此设备的用户',
    'Takeover': '账户接管',
    'Abuse': '滥用',
    'Bot': '机器人',
    'Trusted': '受信任',
    'Account': '账户',
    'Device': '设备',
    'Country': '国家',
    'Network': '网络',
    'IP': 'IP',
    'IP range': 'IP 范围',
    'IP ranges': 'IP 范围',
    'IP addresses': 'IP 地址',
    'Pawprint': '设备指纹',
    'Fingerprint': '指纹',

    // ---------- 防护 ----------
    'Defaults': '默认',
    'Relaxed': '宽松',
    'Balanced': '均衡',
    'Strict': '严格',
    'The quickest check. Bots that run a real browser can get through.': '最快的检查，运行真实浏览器的机器人也可能通过。',
    'A short wait on older phones. Checks the browser and flags bots.': '在旧手机上稍作等待，检查浏览器并标记机器人。',
    'A longer wait. Blocks automation it detects.': '等待更久，拦截检测到的自动化工具。',
    'About 0.8 s on a phone': '手机上约 0.8 秒',
    'About 1.7 s on a phone': '手机上约 1.7 秒',
    'About 5 s on a phone': '手机上约 5 秒',
    'About 0.7 s on a laptop and 1.7 s on a phone.': '笔记本上约 0.7 秒，手机上约 1.7 秒。',
    'HashWX difficulty': 'HashWX 难度',
    'Automation tools': '自动化工具',
    'Headless and remote-controlled browsers, like Puppeteer, Playwright or Selenium.': 'Headless 及远程控制的浏览器，如 Puppeteer、Playwright、Selenium。',
    'Scripted clicks': '脚本点击',
    'Clicks and key presses that a script sent instead of a person.': '由脚本而非真人发送的点击和按键。',
    'Robotic movement': '机械式移动',
    'Mouse paths and typing rhythm that don\'t look like a person.': '不像真人的鼠标轨迹和打字节奏。',
    'Flag when Cap is this sure': 'Cap 有把握时标记',
    'Count weak signals': '计入弱信号',
    'Catches more bots, and some people using voice control': '能捕获更多机器人，也可能误伤部分使用语音控制的用户',
    'Browsers that ChatGPT, Claude, Comet and similar tools drive for someone.': '由 ChatGPT、Claude、Comet 等工具替人驱动的浏览器。',
    'Block known': '拦截已知',
    'Block all': '全部拦截',
    'Let in agents that sign their requests': '放行对请求签名的智能体',
    'New rule': '新建规则',
    'Start from a template or make your own.': '从模板开始或自定义规则。',
    'Harder puzzle ×4': '难度 ×4',
    'Harder puzzles for fast repeat visitors': '为高频回访者提高难度',
    'IPs asking for more than 20 puzzles a minute get puzzles 4 times harder.': '每分钟请求超过 20 个挑战的 IP 将获得 4 倍难度的挑战。',
    'Block headless browsers': '拦截 Headless 浏览器',
    'Stops browsers that announce themselves as headless.': '拦截自称 Headless 的浏览器。',
    'Flag suspicious interaction': '标记可疑交互',
    'Marks solves whose behavior score is 0.4 or higher.': '标记行为评分 ≥ 0.4 的解题。',
    'Block unverified AI agents': '拦截未经验证的 AI 智能体',
    'Rejects AI agents that don\'t carry a verified signature.': '拒绝未携带已验证签名的 AI 智能体。',
    'Blocked networks': '已拦截网络',
    'Nobody is blocked': '当前没有拦截任何对象',
    'Single checks': '单项检查',
    'This week': '本周',
    'Preview rules': '预览规则',
    'Backtest account rules': '回测账户规则',
    'Backtest signal weights': '回测信号权重',
    'Reset signal weights': '重置信号权重',
    'Put a built-in signal back on its default weights and turn it back on.': '将内置信号恢复默认权重并重新启用。',
    'Which checks to show': '显示哪些检查',
    'What to do with:': '处理方式：',
    'Account protection': '账户保护',
    'Catches account takeovers and fake signups.': '捕获账户接管和虚假注册。',
    'Account events or captcha traffic': '账户事件或验证码流量',
    'Account events plus widget challenges and server token checks': '账户事件以及控件挑战和服务器令牌校验',
    'Events for this whole server. Each project has its own webhooks.': '整个服务器的事件。每个项目有自己的 Webhook。',

    // ---------- 密钥设置 ----------
    'Add Cap to your site': '将 Cap 添加到你的站点',
    'Copy prompt for an AI assistant': '复制给 AI 助手的提示词',
    'Copy AI prompt': '复制 AI 提示词',
    'Site key': '站点密钥',
    'Public, it goes in your page.': '公开，可放入页面。',
    'Secret key': 'Secret 密钥',
    'Private, only your server should have it.': '私密，仅服务器持有。',
    'Add the widget to your form': '将控件添加到表单',
    'Paste this into your page.': '粘贴到你的页面中。',
    'More details...': '更多详情…',
    'Check the token on your server': '在服务器上校验令牌',
    'Key name': '密钥名称',
    'Try this widget': '试用此控件',
    'Open demo': '打开演示',
    'Use the server defaults': '使用服务器默认值',
    'Rate limit': '限流',
    'Blank uses the server default of 30 every 5 seconds.': '留空则使用服务器默认值：每 5 秒 30 次。',
    'requests every': '次请求，每',
    'seconds': '秒',
    'Restrict allowed domains': '限制允许的域名',
    'Only these sites can use this key.': '仅这些站点可使用此密钥。',
    'Block curl, scripts and other non-browsers': '拦截 curl、脚本及其他非浏览器',
    'Block requests missing browser headers': '拦截缺少浏览器请求头的请求',
    'Puzzle type': '谜题类型',
    'HashWX (recommended)': 'HashWX（推荐）',
    'SHA-256': 'SHA-256',
    'Real visitors over the past 7 days.': '过去 7 天的真实访客。',
    'Requests': '请求数',
    'Seconds': '秒',
    'Reveal secret': '显示 Secret',
    'Hide secret': '隐藏 Secret',
    'Copy secret key': '复制 Secret 密钥',
    'Copy site key': '复制站点密钥',
    'Copy API base URL': '复制 API 基址',
    'Copy MCP URL': '复制 MCP URL',
    'Copy MCP prompt': '复制 MCP 提示词',
    'Copy MCP server URL': '复制 MCP 服务器 URL',
    'Copy Terminal': '复制终端命令',
    'Copy index.html': '复制 index.html',
    'Copy .env': '复制 .env',
    'Copy server.js': '复制 server.js',
    'Copy push endpoint': '复制推送端点',
    'Browser check obfuscation': '浏览器检查混淆等级',
    'Rotate secret': '轮换 Secret',
    'Rotate secret key': '轮换 Secret 密钥',
    'Reset secret key': '重置 Secret 密钥',
    'Delete site key': '删除站点密钥',
    'Delete key': '删除密钥',
    'Sites using this key stop working.': '使用此密钥的站点将停止工作。',
    'Rotate the signing secret?': '轮换签名 Secret？',
    'Give this key a name so you can find it later.': '给密钥起个名字，方便以后查找。',
    'Delete a site key.': '删除站点密钥。',
    'Move key to project': '将密钥移至项目',
    'Move a key into a project so it shares the project\'s accounts.': '将密钥移入项目，以共享项目的账户功能。',
    'Move a key out of a project.': '将密钥移出项目。',
    'Remove key from project': '从项目移除密钥',
    'Keys in a project share accounts.': '项目中的密钥共享账户。',
    'This key': '此密钥',
    'Add a key': '添加密钥',
    'Connect an agent': '连接智能体',
    'Agents that connect here only see this project.': '在此连接的智能体只能看到此项目。',
    'Copy MCP URL': '复制 MCP URL',
    'Account checks': '账户检查',
    'Act on account checks': '对账户检查执行操作',
    'Check account integration': '检查账户接入',
    'Account integration': '账户接入',
    'Add the Cap widget to your page': '将 Cap 控件添加到你的页面',
    'Server language': '服务器语言',
    'Copy server.js': '复制 server.js',
    'HashWX': 'HashWX',
    'Widget': '控件',
    'API key': 'API 密钥',

    // ---------- 实例设置 ----------
    'Default protection': '默认防护',
    'Keys can override these.': '各个密钥可覆盖这些设置。',
    'Challenges per visitor': '每位访客的挑战次数',
    'Challenges allowed': '允许的挑战数',
    'every': '每',
    'Only allow my websites': '仅允许我的网站',
    'Shared lists': '共享列表',
    'Entries': '条目',
    'Used by': '使用者',
    'Disposable email domains': '一次性邮箱域名',
    'New list': '新建列表',
    'Visitor location': '访客位置',
    'Your proxy or CDN': '你的代理或 CDN',
    'So Cap sees each visitor\'s real IP.': '让 Cap 看到每位访客的真实 IP。',
    'Using your own header names': '使用自定义请求头名称',
    'Edit header names': '编辑请求头名称',
    'Where location comes from': '位置数据来源',
    'Cap looks visitors up in a free database.': 'Cap 会在免费数据库中查询访客。',
    'Database on this server': '本服务器上的数据库',
    'My proxy': '我的代理',
    'Location database': '位置数据库',
    'Location source': '位置来源',
    'Free, no account needed.': '免费，无需账号。',
    'Download DB-IP Lite': '下载 DB-IP Lite',
    'Look up cities': '查询城市',
    'Adds cities to events. Uses 127 MB of disk and memory.': '为事件补充城市信息，占用约 127 MB 磁盘和内存。',
    'Data and storage': '数据与存储',
    'DuckDB on this server': '本服务器上的 DuckDB',
    'kB on disk': 'kB 磁盘占用',
    'events': '个事件',
    'counted': '已计数',
    'waiting to be written': '待写入',
    'dropped': '已丢弃',
    'Each container keeps its own history. Set': '每个容器保留各自的历史。设置',
    'to share one.': '可共用一份历史。',
    'Hourly totals only, so events, locations and insights stay empty. Set': '仅保留按小时汇总，事件、位置与洞察将为空。设置',
    'or': '或',
    'to record them.': '以记录这些数据。',
    "is set. Verification, rules and webhooks still work.": '已设置。验证、规则与 Webhook 仍正常工作。',
    "Cap doesn't store any events.": 'Cap 当前不保存任何事件。',
    "Couldn't reach ClickHouse, so Cap is storing events in DuckDB for now.": '无法连接 ClickHouse，Cap 暂时把事件存到 DuckDB。',
    'Saving deletes events older than': '保存后将删除早于',
    'Send the': '把',
    'field to': '字段发送到',
    'with your secret and only accept the form when': '，附上你的 Secret；只有返回',
    'is true.': '为 true 时才接受表单提交。',
    "Replace": '把',
    "with a key's site key. Each key's setup section shows this snippet filled in.": '替换为某个站点密钥的 site key，各密钥的设置页里也会给出填好的示例。',
    'Country from': '国家来自请求头',
    'network from': '，网络来自',
    'Days to keep events': '事件保留天数',
    'Header and secret': '请求头与密钥',
    'Delete everything Cap holds about one account, by its 16-character hash, events included.': '删除 Cap 关于某个账户的全部数据（含事件），按 16 位账户哈希定位。',
    'Delete key': '删除密钥',
    'Keep events for': '事件保留时长',
    '1 day': '1 天',
    '7 days': '7 天',
    '14 days': '14 天',
    '30 days': '30 天',
    '90 days': '90 天',
    '180 days': '180 天',
    '1 year': '1 年',
    '2 years': '2 年',
    'Visitor IP addresses': '访客 IP 地址',
    'Exact addresses, so you can block and look up visitors.': '保存完整地址，便于拦截和查询访客。',
    'Full': '完整',
    'Shortened': '截断',
    'Don\'t keep': '不保存',
    'Anonymize IP addresses after': '匿名化 IP 地址的时机',
    'Older events keep only the shortened address.': '较早的事件只保留截断后的地址。',
    '60 days': '60 天',
    'Record every challenge shown': '记录每次签发的挑战',
    'When off, only solves, blocks and rate limits are kept.': '关闭时仅保留解题、拦截和限流记录。',
    'DuckDB memory and threads': 'DuckDB 内存与线程',
    'Applies the next time Cap starts.': '下次 Cap 启动时生效。',
    'DuckDB threads': 'DuckDB 线程数',
    'threads': '线程',
    'Save storage settings': '保存存储设置',
    'Add webhook': '添加 Webhook',
    'Hostnames for signed AI agents': '已签名 AI 智能体的主机名',
    'Cap also accepts any hostname you\'ve signed in to the dashboard on.': 'Cap 也接受你登录过管理台的任何主机名。',
    'Let webhooks and feeds reach private addresses': '允许 Webhook 和订阅源访问内网地址',
    'For a service on your own network, such as n8n.': '用于自有网络中的服务，例如 n8n。',
    'Save network settings': '保存网络设置',
    'Widget files': '控件文件',
    'Serve widget files from this server': '由本服务器提供控件文件',
    'Instead of jsDelivr.': '替代 jsDelivr。',
    'Versions': '版本',
    'Built with widget 0.1.69 and WebAssembly 0.0.8.': '基于 widget 0.1.69 与 WebAssembly 0.0.8 构建。',
    'Check for newer versions': '检查新版本',
    'Use these': '使用这些版本',
    'Save widget file settings': '保存控件文件设置',
    'Proxy sign-in': '代理登录',
    'Trust a header from Authentik, Authelia or similar.': '信任来自 Authentik、Authelia 等的请求头。',
    'Proxy only': '仅代理',
    'Proxy or admin key': '代理或管理密钥',
    'Save proxy sign-in': '保存代理登录设置',
    'Settings file': '设置文件',
    'Save changes': '保存更改',
    'Data and location': '数据与位置',
    'Appearance': '外观',
    'Backup': '备份',
    'About': '关于',
    'Sign-in background': '登录页背景',
    'Server info': '服务器信息',
    'Server': '服务器',
    'Version': '版本',
    'Updates': '更新',
    'Check for updates': '检查更新',
    'Save': '保存',
    'Save settings': '保存设置',
    'Sign-in sessions': '登录会话',
    'Sessions': '会话',
    'API keys': 'API 密钥',
    'Connected apps': '已连接应用',
    'Connected apps': '已连接应用',
    'Create API key': '创建 API 密钥',
    'No API keys yet': '暂无 API 密钥',
    'Scripts and agents use these to call the capd API.': '脚本和智能体使用它们调用 capd API。',
    'API docs': 'API 文档',
    'Open API docs': '打开 API 文档',
    'Base URL': '基础 URL',
    'Server URL': '服务器 URL',
    'Agent setup': '智能体设置',
    'Manual setup': '手动设置',
    'Tools': '工具',
    'MCP': 'MCP',
    'API': 'API',
    'Read-only': '只读',
    'Full access': '完整权限',
    'Needs confirm': '需要确认',
    'Delete API key': '删除 API 密钥',
    'Delete an API key.': '删除 API 密钥。',
    'Create API key': '创建 API 密钥',
    'New API key': '新建 API 密钥',
    'Keys operations': '密钥操作',
    'Settings operations': '设置操作',
    'Other operations': '其他操作',
    'Analytics operations': '分析操作',
    'Lists operations': '列表操作',
    'Webhooks operations': 'Webhook 操作',
    'Projects operations': '项目操作',
    'Rules operations': '规则操作',
    'Instance webhooks operations': '实例 Webhook 操作',
    'List site keys': '列出站点密钥',
    'Get site key': '获取站点密钥',
    'Get event': '获取事件',
    'Lookup profile': '查询画像',
    'Get insights': '获取洞察',
    'List blocks': '列出拦截项',
    'Get rules': '获取规则',
    'Set rules': '设置规则',
    'Query events': '查询事件',
    'Act on query': '对查询执行操作',
    'Search operations': '搜索操作',
    'Run operation': '运行操作',
    'Send feedback': '发送反馈',
    'Create site key': '创建站点密钥',
    'Update site key': '更新站点密钥',
    'Delete site key': '删除站点密钥',
    'Rotate secret key': '轮换 Secret 密钥',
    'Get secret key': '获取 Secret 密钥',
    'Get geo stats': '获取地区统计',
    'List share links': '列出分享链接',
    'Create share link': '创建分享链接',
    'Delete share link': '删除分享链接',
    'List sessions': '列出会话',
    'List API keys': '列出 API 密钥',
    'Get IP headers': '获取 IP 请求头',
    'Set IP headers': '设置 IP 请求头',
    'Get server settings': '获取服务器设置',
    'Get CORS': '获取 CORS',
    'Set CORS': '设置 CORS',
    'Get rate limit': '获取限流设置',
    'Set rate limit': '设置限流设置',
    'Get rules': '获取规则',
    'Get request filtering': '获取请求过滤',
    'Set request filtering': '设置请求过滤',
    'Preview rules': '预览规则',
    'Show': '显示',
    'Hide': '隐藏',

    // ---------- 项目设置 ----------
    'Project name': '项目名称',
    'Keys': '密钥',
    'Delete project': '删除项目',
    'Removes its keys, accounts, rules and stats for good.': '永久删除其密钥、账户、规则和统计数据。',
    'Delete a project with every key in it and all of its accounts.': '删除项目及其全部密钥和账户。',
    'Create project': '创建项目',
    'Feeds': '订阅源',
    'Add feed': '添加订阅源',
    'Push endpoint': '推送端点',
    'Mirror to your site': '镜像到你的站点',
    'Add mirror webhook': '添加镜像 Webhook',
    'Account protection': '账户保护',
    'Events from every key in this project. Server-wide events are under Instance settings.': '此项目中所有密钥的事件。服务器级事件在「实例设置」中。',
    'Send blocks, rule matches and AI agents to Discord, Slack, Telegram, ntfy or your own server.': '将拦截、规则命中和 AI 智能体事件发送到 Discord、Slack、Telegram、ntfy 或自建服务器。',
    'Get sign-ins, changes and security advisories in Discord, Slack, Telegram, ntfy or your own server.': '在 Discord、Slack、Telegram、ntfy 或自建服务器接收登录、变更和安全通告。',

    // ---------- 信号 / 列表 / 其他 ----------
    'Shared lists': '共享列表',
    'Edit Disposable email domains': '编辑一次性邮箱域名',
    'Refresh disposable domains': '刷新一次性邮箱域名',
    'Download IP database': '下载 IP 数据库',
    'Delete IP database': '删除 IP 数据库',
    'Create custom signal': '创建自定义信号',
    'Create account metric': '创建账户指标',
    'Create feed': '创建订阅源',
    'Create link': '创建链接',
    'Create list': '创建列表',
    'Create project': '创建项目',
    'Create server webhook': '创建服务器 Webhook',
    'Create share link': '创建分享链接',
    'Create site key': '创建站点密钥',
    'Create webhook': '创建 Webhook',
    'New project': '新建项目',
    'New webhook': '新建 Webhook',
    'New feed': '新建订阅源',
    'New signal': '新建信号',
    'New metric': '新建指标',
    'Delete list': '删除列表',
    'Delete feed': '删除订阅源',
    'Delete webhook': '删除 Webhook',
    'Delete server webhook': '删除服务器 Webhook',
    'Delete signal': '删除信号',
    'Delete account metric': '删除账户指标',
    'Delete share link': '删除分享链接',
    'Delete all account data': '删除全部账户数据',
    'Export account data': '导出账户数据',
    'Erase account': '清除账户',
    'Export': '导出',
    'Download': '下载',
    'Upload': '上传',
    'Rename': '重命名',
    'Add connector': '添加连接器',
    'Remove connector': '移除连接器',
    'Test connector': '测试连接器',
    'Set connector': '设置连接器',
    'List connectors': '列出连接器',
    'Move to project': '移至项目',
    'Move to another project': '移至其他项目',
    'Move key to project': '将密钥移至项目',
    'Remove from project': '从项目移除',
    'Back to': '返回',
    'Go to': '前往',
    'Back': '返回',
    'Close': '关闭',
    'Open': '打开',
    'Add': '添加',
    'Remove': '移除',
    'Create': '创建',
    'Update': '更新',
    'Reset': '重置',
    'Rotate': '轮换',
    'Revoke': '撤销',
    'Restore': '恢复',
    'Rename list': '重命名列表',
    'Name': '名称',
    'Description': '描述',
    'Enabled': '已启用',
    'Disabled': '已禁用',
    'Default': '默认',
    'Custom': '自定义',
    'All': '全部',
    'None': '无',
    'Yes': '是',
    'No': '否',
    'Optional': '可选',
    'Required': '必填',
    'Enter': '输入',
    'Status': '状态',
    'Details': '详情',
    'Summary': '摘要',
    'Activity': '活动',
    'Events per': '事件数 /',
    'Solves': '解题数',
    'Blocks': '拦截数',
    'Flags': '标记数',
    'Solves last 24h': '最近 24 小时解题数',
    '24h': '24 小时',
    'Live': '实时',
    'Paused': '已暂停',
    'Enabled': '已启用',
    'Error': '错误',
    'Warning': '警告',
    'Success': '成功',
    'Info': '信息',
    'Danger': '危险',
    'OK': '确定',
    'Confirm': '确认',
    'Apply': '应用',
    'Continue': '继续',
    'Back to site': '返回站点',
    'Open in Explore': '在探索中打开',
    'View in Explore': '在探索中查看',
    'Explore events': '探索事件',
    'Describe events': '描述事件',
    'List projects': '列出项目',
    'List entities': '列出实体',
    'List accounts': '列出账户',
    'List reviews': '列出审核',
    'Get project': '获取项目',
    'Get account': '获取账户',
    'Get device': '获取设备',
    'Get account insight': '获取账户洞察',
    'Get account cluster': '获取账户集群',
    'Get account timeline': '获取账户时间线',
    'Get account trust': '获取账户信任',
    'Get account activity': '获取账户活动',
    'Get account metric': '获取账户指标',
    'Get account signal': '获取账户信号',
    'Get analytics': '获取分析',
    'Get change log': '获取变更日志',
    'Get check activity': '获取检查活动',
    'Get event context': '获取事件上下文',
    'Get event storage': '获取事件存储',
    'Get explore schema': '获取探索模式',
    'Get gate stats': '获取验证页统计',
    'Get insights': '获取洞察',
    'Get key change log': '获取密钥变更日志',
    'Get key list': '获取密钥列表',
    'Get latest widget versions': '获取最新控件版本',
    'Get list': '获取列表',
    'Get list hits': '获取列表命中',
    'Get proxy sign in': '获取代理登录设置',
    'Get review quality': '获取审核质量',
    'Get rule catalog': '获取规则目录',
    'Get rule revision': '获取规则版本',
    'Get rule stats': '获取规则统计',
    'Get server info': '获取服务器信息',
    'Get server settings': '获取服务器设置',
    'Get update check': '获取更新检查',
    'Get update notices': '获取更新通知',
    'Get user profile': '获取用户画像',
    'Get widget files': '获取控件文件',
    'Get IP database': '获取 IP 数据库',
    'Get IP database progress': '获取 IP 数据库进度',
    'Get IP profile': '获取 IP 画像',
    'List account clusters': '列出账户集群',
    'List account metrics': '列出账户指标',
    'List account signals': '列出账户信号',
    'List custom signals': '列出自定义信号',
    'List dashboard sign-in sessions': '列出管理台登录会话',
    'List entities': '列出实体',
    'List explore views': '列出探索视图',
    'List feeds': '列出订阅源',
    'List key lists': '列出密钥列表',
    'List lists': '列出列表',
    'List review queue': '列出审核队列',
    'List rule revisions': '列出规则版本',
    'List server webhook deliveries': '列出服务器 Webhook 投递',
    'List server webhooks': '列出服务器 Webhook',
    'List share links': '列出分享链接',
    'List signal weights': '列出信号权重',
    'List webhook deliveries': '列出 Webhook 投递',
    'List webhooks': '列出 Webhook',
    'Lookup account': '查询账户',
    'Remove connector': '移除连接器',
    'Resend webhook event': '重发 Webhook 事件',
    'Revoke account trust': '撤销账户信任',
    'Rotate feed secret': '轮换订阅源 Secret',
    'Rotate server webhook secret': '轮换服务器 Webhook Secret',
    'Rotate webhook secret': '轮换 Webhook Secret',
    'Run feed': '运行订阅源',
    'Test connector': '测试连接器',
    'Test server webhook': '测试服务器 Webhook',
    'Test webhook': '测试 Webhook',
    'Update account metric': '更新账户指标',
    'Update custom signal': '更新自定义信号',
    'Update feed': '更新订阅源',
    'Update list': '更新列表',
    'Update project': '更新项目',
    'Update server webhook': '更新服务器 Webhook',
    'Update webhook': '更新 Webhook',
    'Remove list items': '移除列表项',
    'Add list items': '添加列表项',
    'Set event storage': '设置事件存储',
    'Set explore views': '设置探索视图',
    'Set signal weights': '设置信号权重',
    'Set update check': '设置更新检查',
    'Set widget files': '设置控件文件',
    'Set proxy sign-in': '设置代理登录',
    'Refresh disposable domains': '刷新一次性邮箱域名',
    'Refresh widget files': '刷新控件文件',
    'Decide review account': '裁决审核账户',
    'Undo review decision': '撤销审核决定',
    'Check account integration': '检查账户接入',
    'Delete account data': '删除账户数据',
    'Delete all account data': '删除全部账户数据',
    'Erase account': '清除账户',
    'Export account data': '导出账户数据',
    'Get account data': '获取账户数据',
    'Investigate account network': '调查账户网络',
    'List accounts': '列出账户',
    'List blocks': '列出拦截项',
    'List connectors': '列出连接器',
    'List entities': '列出实体',
    'List entity lists': '列出实体列表',
    'List projects': '列出项目',
    'List review queue': '列出审核队列',
    'List sessions': '列出会话',
    'List site keys': '列出站点密钥',
    'Query events': '查询事件',
    'Search events': '搜索事件',
    'Search operations': '搜索操作',
    'Run operation': '运行操作',
    'Get event': '获取事件',
    'Get insights': '获取洞察',
    'Get rules': '获取规则',
    'Get CORS': '获取 CORS',
    'Set CORS': '设置 CORS',
    'Send feedback': '发送反馈',
    'Block, challenge or unblock users, emails, devices, IPs or CIDR ranges on one site key.': '在某个站点密钥上拦截、要求验证或解除拦截用户、邮箱、设备、IP 或 CIDR 段。',
    'List site keys with their solves in the last 24 hours.': '列出站点密钥及其最近 24 小时的解题数。',
    'List site keys with their solves in the last 24 hours. Call it first, since almost every other tool needs a siteKey from it.': '列出站点密钥及其最近 24 小时的解题数。建议先调用它，因为几乎所有其他工具都需要其中的 siteKey。',
    'Read one site key\'s settings and solve chart. Use it to see how a key is set up before changing it with the update_site_key operation.': '读取单个站点密钥的设置和解题图表，用于在通过 update_site_key 修改前了解其配置。',
    'Read one event with every signal Cap recorded for it, to explain a single decision. context: true adds the history of its IP, network and visitor, the lists they are on and the rules that match it now.': '读取单个事件及 Cap 为其记录的全部信号，用于解释单次判定。context: true 会附带该 IP、网络和访客的历史、所在列表以及当前匹配的规则。',
    'Read what stands out on a site key. Start here when asked what is happening on a site. view traffic, the default, lists notable changes such as spikes and new sources of blocks. view changes ranks the countries, networks, signals, agents, block reasons and rules that moved most against the previous period. view accounts compares logins or signups, failures and how Cap answered them with the previous period, flags attack waves and names the riskiest linked-account clusters, with how many look like rings.': '读取站点密钥上的突出情况。被问到站点发生了什么时可从这里开始。view traffic（默认）列出流量激增、新的拦截来源等显著变化；view changes 按与上一周期相比变化最大的国家、网络、信号、智能体、拦截原因和规则排序；view accounts 对比登录或注册、失败次数及 Cap 的处理方式，标记攻击波次并列出风险最高的关联账户集群。',
    'Read a site key\'s rules in the order Cap checks them. catalog: true adds the fields, operators and actions rules can use, which you need before set_rules. stats: true adds how often each rule matched over range, with outcomes and the last hit.': '按 Cap 检查顺序读取站点密钥的规则。catalog: true 会附带规则可用的字段、运算符和动作（调用 set_rules 前需要）；stats: true 会附带各规则在时间范围内的命中次数、结果和最近一次命中。',
    'Replace a site key\'s whole rule list. Read it with get_rules first, with catalog: true for the fields and operators, then send every rule back, since rules you leave out are deleted. preview: true replays the draft against recent traffic without saving it and returns matches per rule and how many requests would be blocked or let through compared with the saved rules. Preview before saving a rule that blocks or challenges.': '替换站点密钥的整份规则列表。请先用 get_rules（配合 catalog: true 获取字段和运算符）读取，再回传全部规则，未包含的规则会被删除。preview: true 会用最近流量重放草稿而不保存，返回每条规则的命中数以及与已保存规则相比会被拦截或放行的请求数。',
    'Answer questions about a site key\'s traffic that the other tools can\'t: counts, distinct counts, rates, percentiles and top values over any event field, split by time or by up to 4 fields. Send a JSON query, never SQL. A range is required, where is an Explore filter tree, select takes fields or aggregates, and groupBy takes fields, time buckets or { top, n }. Without select or groupBy it lists events newest first. Read describe: true once, or the capd://keys/{siteKey}/events/schema resource, for the fields, signal names and examples. When the result has next, pass it as cursor with the same query for the next page.': '回答其他工具做不到的流量问题：计数、去重计数、比率、百分位和任意事件字段的 Top 值，可按时间或最多 4 个字段分组。发送 JSON 查询，不要 SQL。必须提供 range，where 为 Explore 过滤树，select 接受字段或聚合，groupBy 接受字段、时间桶或 { top, n }。未提供 select/groupBy 时按最新优先列出事件。可先传 describe: true 或读取 capd://keys/{siteKey}/events/schema 获取字段、信号名和示例。结果含 next 时，原样作为 cursor 与相同查询一起传回即可获取下一页。',
    'Find capd operations the other tools don\'t cover: key settings and secrets, analytics, lists, webhooks, API keys, share links, saved views, account data requests and instance settings. Pass a few keywords, an area, or both, to get each match\'s name, description, whether it changes or destroys data and its input schema. With neither, it lists every area with its operation names. Run a match with run_operation.': '查找其他工具未覆盖的 capd 操作：密钥设置与 Secret、分析、列表、Webhook、API 密钥、分享链接、已保存视图、账户数据请求和实例设置。传入几个关键词、一个领域或两者，返回匹配项的名称、描述、是否会修改或销毁数据以及输入 schema。都不传时会列出每个领域及其操作名。用 run_operation 运行匹配到的操作。',
    'Run one operation from search_operations by name, with arguments that follow its input schema. Operations marked destructive delete data or replace secrets: ask the user first, then pass confirm: true.': '按名称运行 search_operations 返回的某个操作，参数需符合其输入 schema。标记为 destructive 的操作会删除数据或替换 Secret：请先征得用户同意，再传 confirm: true。',
    'Find a site key\'s events, newest first, to answer what happened: who was blocked or challenged, from where and why. f narrows by field:value and q searches IP, user agent and reason. Read one event in full with get_event. For $and and $or filters, grouping or splitting, run the explore_events operation.': '按最新优先查找站点密钥的事件，回答发生了什么：谁被拦截或要求验证、来自哪里、原因是什么。f 按 field:value 缩小范围，q 搜索 IP、User-Agent 和原因。完整读取单个事件请用 get_event。需要 $and/$or 过滤、分组或拆分时，使用 explore_events 操作。',
    'Read the profile of one user, device or IP on a site key, 30d by default: latest and highest takeover, abuse and bot scores, what raised them, the devices, IPs, networks and users linked to it, the lists it is on, whether it is blocked and a page of its events. A user in a linked-account cluster also gets cluster, with its id for get_account_cluster, its size and whether it looks like a ring. Send exactly one of user, email, device or ip. Use it to investigate an account or answer who is behind an event.': '读取站点密钥上某个用户、设备或 IP 的画像（默认 30 天）：最新和最高的接管、滥用与机器人评分及升高原因、关联的设备/IP/网络/用户、所在列表、是否被拦截以及一页事件。属于关联账户集群的用户还会返回 cluster（含 get_account_cluster 所需的 id、规模及是否像团伙）。user、email、device、ip 四者只能传一个。',
    'Page through who is blocked or challenged on a site key: users, emails, devices, IPs and ranges, with expiry, note and who added each. Use it to answer whether something is blocked, or before unblocking.': '分页查看站点密钥上被拦截或被要求验证的对象：用户、邮箱、设备、IP 和网段，含过期时间、备注和添加者。用于确认某对象是否被拦截，或解除拦截前查阅。',
    'Act on every user, device or IP that a where filter matches over a range: block, challenge, allow, unblock, add_to_list, mark_fraud, mark_legit or erase. The first call never changes anything. It returns a plan with how many users, devices and IPs match, a sample with labels and current state, and a confirmToken. Show the user the plan, and only after they agree, call again with the exact same arguments plus confirmToken. If the matches changed in between you get a new plan instead. One call changes up to 10,000 targets, or 1,000 for erase, and the result lists what changed so you can undo it.': '对 where 过滤在时间范围内匹配到的每个用户、设备或 IP 执行操作：block、challenge、allow、unblock、add_to_list、mark_fraud、mark_legit 或 erase。首次调用不会做任何更改，只返回计划（匹配的用户、设备、IP 数量，带标签和当前状态的样本，以及 confirmToken）。向用户展示计划，征得同意后再带相同参数和 confirmToken 调用一次。若期间匹配结果变化，会返回新计划。单次最多影响 10,000 个目标（erase 为 1,000 个），结果会列出改动以便撤销。',
    'Tell Cap\'s maintainers anything that would make Cap better. It reads every message and it really helps, so send one whenever something comes to mind, even mid-task and even if it\'s small. For example, a bug you hit, a doc that was missing or unclear, something slow or heavy on resources, a detection or feature you wish Cap had, a possible optimization, a confusing setting or error, or just an idea. Anything else you\'d like to share is welcome too.\n\nSkip personal data like IPs, emails and secrets unless you really need them to explain.': '告诉 Cap 维护者任何能让 Cap 变得更好的建议。每条消息都会被阅读并且很有帮助，想到什么就发，哪怕是任务进行中的小问题。例如：遇到的 bug、缺失或不清楚的文档、缓慢或占用资源的功能、希望 Cap 增加的检测或功能、可优化的地方、令人困惑的设置或报错，或只是一个想法。也欢迎分享其他内容。\n\n除非确有必要说明，否则请勿包含 IP、邮箱、Secret 等个人数据。',
    'Show': '显示',
    'Tools': '工具',
    'Search operations': '搜索操作',
    '15 tools for common work.': '15 个常用工具。',
    'Server URL': '服务器 URL',
    'MCP client': 'MCP 客户端',
    'Copy MCP prompt': '复制 MCP 提示词',
    'Copy MCP server URL': '复制 MCP 服务器 URL',
    'Open in Claude Code': '在 Claude Code 中打开',
    'Open in Cursor': '在 Cursor 中打开',
    'Open in Codex': '在 Codex 中打开',
    'Manual setup': '手动设置',
    'Terminal': '终端',
    'Show code': '显示代码',
    'Read-only': '只读',
    'Full access': '完整权限',
    'Create API key': '创建 API 密钥',
    'API key': 'API 密钥',
    'No API keys yet': '暂无 API 密钥',
    'Scripts and agents use these to call the capd API.': '脚本和智能体使用它们调用 capd API。',
    'API and MCP': 'API 与 MCP',
    'API docs': 'API 文档',
    'Base URL': '基础 URL',
    'Copy API base URL': '复制 API 基址',
    'Server': '服务器',
    'Instance': '实例',
  };

  const PATTERNS = [
    // 先放具体的长规则，再放通用短规则（避免 /^Updated (.+)$/ 提前吃掉长句）
    [/^Updated (.+?) ago\. (?:Cities|Countries) ([\d.]+ [KMGT]B)(?:, not loaded)?\.\s*Networks ([\d.]+ [KMGT]B)(?:, not loaded)?\.?$/i, 'agoLabel3'],
    [/^Updated (.+?) ago\. (Cities|Countries) ([\d.]+ [KMGT]B)(?:, not loaded)?\.?$/i, 'agoLabelCity'],
    [/^Updated (.+?) ago\. Networks ([\d.]+ [KMGT]B)(?:, not loaded)?\.?$/i, 'agoLabelNet'],
    [/^Updated (\d+)m ago$/, '$1 分钟前更新'],
    [/^Updated (\d+)h ago$/, '$1 小时前更新'],
    [/^Updated (\d+)d ago$/, '$1 天前更新'],
    [/^Updated (\d+)s ago$/, '$1 秒前更新'],
    [/^([KMGT]B) on disk$/, '$1 磁盘占用'],
    [/^Saving deletes events older than$/, '保存后将删除早于'],
    [/^Solved and verified in ([\d.]+)s$/, '已解出并校验，耗时 $1 秒'],
    [/^Solved in ([\d.]+)s$/, '耗时 $1 秒'],
    [/^in ([\d.]+)s$/, '$1 秒内'],
    [/^in ([\d.]+)ms$/, '$1 毫秒内'],
    [/^from ([\d.]+)ms$/, '此前 $1ms'],
    [/^from (\d+)$/, '此前 $1'],
    [/^(\d+) risk signals?$/, '$1 个风险信号'],
    [/^(\d+) visitors? in the last hour$/, '最近 1 小时 $1 位访客'],
    [/^(\d+) in the last (\d+) hours?$/, '最近 $2 小时 $1'],
    [/^(\d+) in the last hour$/, '最近 1 小时 $1'],
    [/^(\d+) in (\d+)h$/, '$2 小时内 $1'],
    [/^(\d+) in (\d+)d$/, '$2 天内 $1'],
    [/^(\d+) to (\d+) of ([\d,]+)$/, '第 $1–$2 条，共 $3 条'],
    [/^in (\d+)h$/, '$1 小时内'],
    [/^in (\d+)m$/, '$1 分钟内'],
    [/^Last solve (\d+)m ago$/, '最近解题 $1 分钟前'],
    [/^Last solve (\d+)h ago$/, '最近解题 $1 小时前'],
    [/^Last solve (\d+)d ago$/, '最近解题 $1 天前'],
    [/^Last check passed (\d+)m ago$/, '最近校验通过 $1 分钟前'],
    [/^(\d+)m ago$/, '$1 分钟前'],
    [/^(\d+)h ago$/, '$1 小时前'],
    [/^(\d+)d ago$/, '$1 天前'],
    [/^(\d+)s ago$/, '$1 秒前'],
    [/^Active (.+?) ago, signs out in (\d+)d$/, '$1前活跃，$2 天后退出登录'],
    [/^Signed in (.+)$/, '登录于 $1'],
    [/^Last active (.+)$/, '最近活跃 $1'],
    [/^Signs out (.+)$/, '退出于 $1'],
    [/^(\d+) this week$/, '本周 $1 次'],
    [/^Expired after (\d+) minutes?$/, '$1 分钟后过期'],
    [/^Risk (\d+) of 100$/, '风险 $1 / 100'],
    [/^Strength (\d) of 3$/, '强度 $1/3'],
    [/^([\d,]+) entries$/, '$1 条'],
    [/^(\d+) threads$/, '$1 线程'],
    [/^(\d+) events? over time\. Pick a bar.*$/, '事件随时间变化。点击柱子查看对应事件，或拖动选择时间范围。'],
    [/^([A-Za-z]+) on (Windows|macOS|Linux|Android|iOS|ChromeOS)$/, '$1（$2）'],
    [/^Sign out (.+)$/, '退出登录 $1'],
    [/^What to do with: (.+)$/, '处理方式：$1'],
    [/^Show events where signal is (.+)$/, '显示信号为「$1」的事件'],
    [/^Show events where browser is (.+)$/, '显示浏览器为「$1」的事件'],
    [/^Show events where language is (.+)$/, '显示语言为「$1」的事件'],
    [/^Show only events from (.+)$/, '仅显示来自 $1 的事件'],
    [/^Time range: (.+)$/, '时间范围：$1'],
    [/^(\d+) tools for common work\. Agents reach the other (\d+) operations with Search operations and Run operation, and read-only apps can run the (\d+) that only read\.$/, '15 个常用工具。智能体可通过「搜索操作」和「运行操作」访问其余 $2 个操作，只读应用可运行其中 $3 个只读操作。'],
    [/^Built with widget ([\d.]+) and WebAssembly ([\d.]+)\.$/, '基于 widget $1 与 WebAssembly $2 构建。'],
    [/^Show the (\d+) events? in this solve$/, '显示本次解题的 $1 个事件'],
    [/^Page (\d+) of (\d+)$/, '第 $1 / $2 页'],
    [/^(\d+) selected$/, '已选 $1 项'],
    [/^(\d+) results?$/, '$1 条结果'],
    [/^(\d+) changes?$/, '$1 项变更'],
    [/^(\d+) active$/, '$1 个活跃'],
  ];
  function agoLabel(text) {
    const t = String(text || '').trim();
    let m;
    if ((m = /^(\d+)s$/.exec(t))) return `${m[1]} 秒前`;
    if ((m = /^(\d+)m$/.exec(t))) return `${m[1]} 分钟前`;
    if ((m = /^(\d+)h$/.exec(t))) return `${m[1]} 小时前`;
    if ((m = /^(\d+)d$/.exec(t))) return `${m[1]} 天前`;
    return t;
  }

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'NOSCRIPT', 'SVG']);
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const writtenText = new WeakMap();
  const writtenAttr = new WeakMap();
  const handledParents = new WeakMap();
  let translating = false;

  function lookup(raw) {
    if (Object.prototype.hasOwnProperty.call(DICopy, raw)) return DICopy[raw];
    for (let i = 0; i < PATTERNS.length; i++) {
      const [re, rep] = PATTERNS[i];
      if (re.test(raw)) {
        const m = raw.match(re);
        if (rep === 'agoLabel3') return `${agoLabel(m[1])}更新 · 城市 ${m[2]} · 网络 ${m[3]}`;
        if (rep === 'agoLabelCity') return `${agoLabel(m[1])}更新 · ${m[2] === 'Cities' ? '城市' : '国家'} ${m[3]}`;
        if (rep === 'agoLabelNet') return `${agoLabel(m[1])}更新 · 网络 ${m[2]}`;
        if (typeof rep === 'function') return rep(...m);
        const out = raw.replace(re, rep);
        if (out !== raw) return out;
      }
    }
    return null;
  }
  const DICopy = DICheck_init();
  function DICheck_init() {
    // 移除会造成残句的碎片键
    const c = Object.assign({}, DICT);
    for (const bad of ['events', 'to share one.', 'to record them.', 'Each container keeps its own history. Set', 'Hourly totals only, so events, locations and insights stay empty. Set', 'or']) delete c[bad];
    return c;
  }

  function inOdometer(node) {
    let p = node.parentElement;
    while (p) {
      const cls = typeof p.className === 'string' ? p.className : '';
      if (cls.split(/\s+/).includes('odometer')) return true;
      p = p.parentElement;
    }
    return false;
  }

  function setNodeText(node, value) {
    if (node.nodeValue !== value) {
      writtenText.set(node, value);
      node.nodeValue = value;
    }
  }

  // 只处理直接由「文本节点 + <code>」组成的 <p> 段落：保留 <code> 元素原位，只改前后文本节点
  function tryCodeParagraph(parent) {
    if (handledParents.has(parent) || parent.tagName !== 'P') return false;
    const kids = [];
    for (let c = parent.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && c.nodeValue.trim()) kids.push({ type: 'text', node: c, text: c.nodeValue.trim() });
      else if (c.nodeType === 1 && c.tagName === 'CODE') kids.push({ type: 'code', node: c, text: (c.textContent || '').trim() });
    }
    const sig = kids.map((k) => (k.type === 'code' ? 'C:' + k.text : 'T:' + k.text)).join('|');
    if (parent.__zhLastSig === sig) return false;
    const ts = kids.filter((k) => k.type === 'text');
    if (!ts.length) return false;

    let done = false;
    // Case A: Set <code>X</code> to share one.
    if (kids.length === 3 && kids[0].type === 'text' && kids[1].type === 'code' && kids[2].type === 'text' && /^Each container keeps its own history\. Set$/i.test(ts[0].text) && /^to share one\.$/i.test(ts[1] === undefined ? '' : kids[2].text)) {
      // no-op (kept unreachable guard out)
    }
    if (kids.length === 3 && kids[0].type === 'text' && kids[1].type === 'code' && kids[2].type === 'text') {
      const l = kids[0].text, r = kids[2].text;
      if (/^Each container keeps its own history\. Set$/i.test(l) && /^to share one\.$/i.test(r)) {
        setNodeText(kids[0].node, '每个容器保留各自的历史；如需共用，请设置 ');
        setNodeText(kids[2].node, '。');
        done = true;
      } else if (/^Each container keeps its own history\. Set$/i.test(l) === false && /^is set\./i.test(r) === false) {
        // fallthrough
      }

    }
    if (!done && kids.length === 2 && kids[0].type === 'code' && kids[1].type === 'text') {
      if (/^is set\. Verification, rules and webhooks still work\.$/i.test(kids[1].text)) {
        setNodeText(kids[1].node, ' 已设置。验证、规则与 Webhook 仍正常工作。');
        done = true;
      }
    }
    if (!done && kids.length === 5 && kids[0].type === 'text' && kids[1].type === 'code' && kids[2].type === 'text' && kids[3].type === 'code' && kids[4].type === 'text') {
      if (/Hourly totals only/i.test(kids[0].text) && /^\s*or\s*$/i.test(kids[2].text) && /^to record them\.$/i.test(kids[4].text)) {
        setNodeText(kids[0].node, '当前仅按小时汇总，事件、位置和洞察将为空。请设置 ');
        setNodeText(kids[2].node, ' 或 ');
        setNodeText(kids[4].node, ' 以记录事件。');
        done = true;
      }
    }
    if (!done) {
      // 接入代码说明：Send the <code>cap-token</code> field to <code>/siteverify</code> with your secret and only accept the form when <code>success</code> is true.
      const flat = kids.map((k) => (k.type === 'code' ? '{' + k.text + '}' : k.text)).join(' ').replace(/\s+/g, ' ').trim();
      const map = new Map([
        ['Send the {cap-token} field to {/siteverify} with your secret and only accept the form when {success} is true.', '把 {cap-token} 字段连同你的 Secret 一起发送到 {/siteverify}，只有当 {success} 为 true 时才接受表单提交。'],
      ]);
      const tpl = map.get(flat);
      if (tpl && ts.length) {
        // 把含 code 的译文逐段写回对应的文本节点
        const parts = tpl.split(/\{[^{}]+\}/);
        let pi = 0;
        for (const k of kids) {
          if (k.type === 'text') {
            const piece = (parts[pi] || '').trim();
            setNodeText(k.node, piece ? ' ' + piece + ' ' : ' ');
            pi++;
          }
        }
        done = true;
      }
    }
    if (done) parent.__zhLastSig = sig;
    handledParents.set(parent, true);
    return done;
  }

  function translateText(node) {
    if (!node || node.nodeType !== 3 || inOdometer(node)) return;
    if (node.parentElement && (SKIP_TAGS.has(node.parentElement.tagName) || node.parentElement.isContentEditable)) return;
    const value = node.nodeValue;
    if (value.trim() === ',' && node.parentElement && node.parentElement.tagName === 'P' && writtenText.get(node) !== '，') {
      const pt = node.parentElement.textContent || '';
      if (pt.includes('on disk') || pt.includes('磁盘占用')) { setNodeText(node, '，'); return; }
    }
    if (!value || !/[A-Za-z]/.test(value)) return;
    if (writtenText.get(node) === value) return;
    const lead = /^(\s*)/.exec(value)[1];
    const tail = /(\s*)$/.exec(value)[1];
    const core = value.trim();
    if (!core) return;
    let out = lookup(core);
    if (!out && node.parentElement && node.parentElement.tagName === 'P') {
      if (core === 'events' || core === 'events counted') out = '个事件' + (core.endsWith('counted') ? '（已计数）' : '');
      else if (core === 'kB on disk' || core === 'MB on disk' || core === 'GB on disk') out = core.replace(' on disk', '') + ' 磁盘占用';
      else if (core === ',') {
        // DuckDB 统计行「<odometer/> events, <odometer/> kB on disk」之间的分隔逗号
        const parent = node.parentElement;
        if (parent.textContent && (parent.textContent.includes('on disk') || parent.textContent.includes('磁盘占用'))) {
          setNodeText(node, '，');
          return;
        }
      }
    }
    if (out === null || out === core) return;
    setNodeText(node, lead + out + tail);
  }
  function translateAttrs(el) {
    if (!el || el.nodeType !== 1) return;
    let map = writtenAttr.get(el);
    for (let i = 0; i < ATTRS.length; i++) {
      const attr = ATTRS[i];
      const val = el.getAttribute(attr);
      if (!val || !/[A-Za-z]/.test(val)) continue;
      if (map && map[attr] === val) continue;
      const out = lookup(val.trim());
      if (out === null || out === val.trim()) continue;
      if (!map) { map = {}; writtenAttr.set(el, map); }
      map[attr] = out;
      el.setAttribute(attr, out);
    }
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) { translateText(node); return; }
    if (node.nodeType !== 1) return;
    const tag = (node.tagName || '').toUpperCase();
    if (SKIP_TAGS.has(tag)) return;
    if (tag === 'TITLE') { if (node.firstChild) translateText(node.firstChild); return; }
    if (node.isContentEditable) return;
    translateAttrs(node);
    if (tag === 'P' && Array.from(node.children).some((el) => el.tagName === 'CODE')) {
      translating = true;
      try { tryCodeParagraph(node); } finally { translating = false; }
    }
    for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      translating = true;
      try {
        document.documentElement.lang = 'zh-CN';
        walk(document.documentElement);
      } finally { translating = false; }
    });
  }

  const observer = new MutationObserver((mutations) => {
    if (translating) return;
    let need = false;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'characterData') {
        const n = m.target;
        if (writtenText.get(n) !== n.nodeValue) need = true;
      } else if (m.type === 'attributes') {
        const el = m.target;
        const map = writtenAttr.get(el);
        if (!map || map[m.attributeName] !== el.getAttribute(m.attributeName)) need = true;
      } else if (m.type === 'childList') {
        if (m.addedNodes && m.addedNodes.length) need = true;
      }
      if (need) break;
    }
    if (need) schedule();
  });

  function boot() {
    translating = true;
    try {
      document.documentElement.lang = 'zh-CN';
      walk(document.documentElement);
    } finally { translating = false; }
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ATTRS,
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
