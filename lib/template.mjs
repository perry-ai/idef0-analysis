// Starter template. It is a complete, valid two-level model: copy it, replace
// the labels and flows, and build. Keeping a working decomposition in the
// template teaches the boundary-arrow contract by example.

export function starterTemplate() {
  return {
    schema_version: 1,
    meta: {
      title: '示例系统',
      subtitle: '把客户请求转化为服务结果的 IDEF0 功能模型',
      locale: 'zh-CN',
      project: '示例项目',
      author: '示例作者',
      date: '',
      status: 'DRAFT',
      purpose: '说明功能分解与 ICOM 约束；替换为你的真实系统。',
      viewpoint: '业务与系统架构',
      theme: 'light',
    },
    context: {
      id: 'a0',
      label: '示例系统',
      note: '接收客户请求，按规则处理，交付服务结果。',
      inputs: [
        { id: 'request', label: '客户请求' },
      ],
      controls: [
        { id: 'rules', label: '服务规则' },
      ],
      outputs: [
        { id: 'result', label: '服务结果' },
      ],
      mechanisms: [
        { id: 'team', label: '服务团队' },
        { id: 'system', label: '业务系统' },
        { id: 'store', label: '档案库' },
      ],
      decomposition: {
        title: '示例系统',
        note: '把示例系统拆成受理、处理、归档三个活动。',
        activities: [
          {
            id: 'intake',
            label: '受理请求',
            note: '登记并校验客户请求。',
            inputs: [
              { id: 'request', label: '客户请求' },
            ],
            controls: [
              { id: 'rules', label: '服务规则' },
            ],
            outputs: [
              { id: 'accepted', label: '已受理请求' },
            ],
            mechanisms: [
              { id: 'team', label: '服务团队' },
            ],
            decomposition: {
              title: '受理请求',
              activities: [
                {
                  id: 'register',
                  label: '登记请求',
                  inputs: [{ id: 'request', label: '客户请求' }],
                  controls: [{ id: 'rules', label: '服务规则' }],
                  outputs: [{ id: 'registered', label: '已登记请求' }],
                  mechanisms: [{ id: 'team', label: '受理系统' }],
                },
                {
                  id: 'validate',
                  label: '校验请求',
                  inputs: [{ id: 'registered', label: '已登记请求' }],
                  controls: [{ id: 'rules', label: '服务规则' }],
                  outputs: [{ id: 'accepted', label: '已受理请求' }],
                  mechanisms: [{ id: 'team', label: '受理系统' }],
                },
                {
                  id: 'reject',
                  label: '退回请求',
                  inputs: [{ id: 'request', label: '客户请求' }],
                  controls: [{ id: 'rules', label: '服务规则' }],
                  outputs: [{ id: 'accepted', label: '已受理请求' }],
                  mechanisms: [{ id: 'team', label: '受理系统' }],
                },
              ],
              flows: [
                { from: '.request', to: 'register.request' },
                { from: '.rules', to: 'register.rules' },
                { from: '.rules', to: 'validate.rules' },
                { from: '.rules', to: 'reject.rules' },
                { from: '.team', to: 'register.team' },
                { from: '.team', to: 'validate.team' },
                { from: '.team', to: 'reject.team' },
                { from: 'register.registered', to: 'validate.registered' },
                { from: 'register.registered', to: 'reject.request' },
                { from: 'reject.accepted', to: '.accepted' },
                { from: 'validate.accepted', to: '.accepted' },
              ],
            },
          },
          {
            id: 'process',
            label: '处理请求',
            note: '按服务规则执行。',
            inputs: [{ id: 'accepted', label: '已受理请求' }],
            controls: [{ id: 'rules', label: '服务规则' }],
            outputs: [{ id: 'result', label: '服务结果' }],
            mechanisms: [{ id: 'system', label: '业务系统' }],
          },
          {
            id: 'archive',
            label: '归档结果',
            note: '保存服务结果与过程记录。',
            inputs: [{ id: 'incoming', label: '服务结果' }],
            controls: [{ id: 'rules', label: '服务规则' }],
            outputs: [{ id: 'result', label: '服务结果' }],
            mechanisms: [{ id: 'store', label: '档案库' }],
          },
        ],
        flows: [
          { from: '.request', to: 'intake.request' },
          { from: '.rules', to: 'intake.rules' },
          { from: '.rules', to: 'process.rules' },
          { from: '.rules', to: 'archive.rules' },
          { from: '.team', to: 'intake.team' },
          { from: '.system', to: 'process.system' },
          { from: '.store', to: 'archive.store' },
          { from: 'intake.accepted', to: 'process.accepted' },
          { from: 'process.result', to: 'archive.incoming' },
          { from: 'archive.result', to: '.result' },
        ],
      },
    },
  };
}

export function templateText() {
  return `${JSON.stringify(starterTemplate(), null, 2)}\n`;
}
