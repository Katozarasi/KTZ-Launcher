/* global Java */
/* eslint-disable no-var */
// Forge 47 runs coremods in Nashorn (ES5).
// eslint-disable-next-line no-unused-vars
function initializeCoreMod() {
    var Opcodes = Java.type('org.objectweb.asm.Opcodes')
    var ASMAPI = Java.type('net.minecraftforge.coremod.api.ASMAPI')
    function registry(name) {
        var owner = 'com.blackgear.platform.client.v2.render.' + name
        return {
            target: {type: 'METHOD', 'class': owner, methodName: '<clinit>', methodDesc: '()V'},
            transformer: function(method) {
                // Platform 1.4.2 registers renderers while ModelBakery traverses entrySet.
                // Change only the constructor feeding this class's static RENDERERS map.
                var code = method.instructions
                for(var i = 3; i < code.size(); ++i) {
                    var field = code.get(i)
                    if(field.getOpcode() !== Opcodes.PUTSTATIC || String(field.name) !== 'RENDERERS' ||
                        String(field.owner) !== owner.replace(/\./g, '/') || String(field.desc) !== 'Ljava/util/Map;') continue
                    var create = code.get(i - 3)
                    var init = code.get(i - 1)
                    if(create.getOpcode() !== Opcodes.NEW || String(create.desc) !== 'java/util/HashMap' ||
                        code.get(i - 2).getOpcode() !== Opcodes.DUP ||
                        init.getOpcode() !== Opcodes.INVOKESPECIAL || String(init.owner) !== 'java/util/HashMap' ||
                        String(init.name) !== '<init>' || String(init.desc) !== '()V') continue
                    create.desc = 'java/util/concurrent/ConcurrentHashMap'
                    init.owner = create.desc
                    ASMAPI.log('INFO', 'KTZ Sunlit render fix applied to ' + name)
                    return method
                }
                ASMAPI.log('WARN', 'KTZ Sunlit render fix skipped unexpected initializer for ' + name)
                return method
            }
        }
    }
    return {
        ktz_item_renderers: registry('ItemRendererRegistry'),
        ktz_dynamic_renderers: registry('DynamicItemRenderer')
    }
}
