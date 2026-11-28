import {initExplorerAssetDisclosure} from './local-explorer-asset-disclosure.js';

export function initExplorerAssetReferences({before,references,openReference}) {
  return initExplorerAssetDisclosure({
    before,className:'file-explorer-asset-references',title:'用在哪里',listLabel:'资产引用',
    loading:'正在查找资产引用…',empty:'在已加载的资料中未找到引用。',
    available:record => record.canReadReferences !== false,
    load:references,
    describe(reference) {
      if (reference.kind !== 'collection' || !reference.id || !reference.name) return null;
      return {
        title:reference.name,caption:'合集',action:'打开',
        actionLabel:'打开合集「' + reference.name + '」',
      };
    },
    run:openReference,
  });
}
