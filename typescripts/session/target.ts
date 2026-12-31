import { app, core } from 'photoshop'

export let targetId: number | undefined

export function bindTarget(id: number) {
    targetId = id
}

export function isCurrentTarget() {
    return targetId !== undefined && app.activeDocument?.id === targetId
}

function findDocument(id: number) {
    return Array.from(app.documents).find(doc => doc.id === id)
}

// Placement, masks and layer cleanup all depend on the active document.
// Keep them together under one Photoshop lock, never the network request.
export async function inDocument(
    id: number,
    operation: () => Promise<void>,
    commandName = '写入生成结果'
) {
    for (let attempt = 0; ; attempt++) {
        let entered = false
        try {
            await core.executeAsModal(async () => {
                entered = true
                const target = findDocument(id)
                if (!target) throw new Error('原文档已关闭')
                const previous = app.activeDocument
                try {
                    if (previous?.id !== id) app.activeDocument = target
                    if (app.activeDocument?.id !== id) throw new Error('无法激活原文档')
                    await operation()
                } finally {
                    if (previous && previous.id !== id && findDocument(previous.id)) {
                        app.activeDocument = previous
                    }
                }
            }, { commandName })
            return
        } catch (error: any) {
            // Photoshop may be busy with a brush stroke. Never replay a partial edit.
            if (entered || error?.number !== 9 || attempt >= 20) throw error
            await new Promise(resolve => setTimeout(resolve, 250))
        }
    }
}

export async function withTarget(operation: () => Promise<void>) {
    const id = targetId
    if (id === undefined) return
    try {
        await inDocument(id, async () => {
            if (id === targetId) await operation()
        })
    } catch (error) {
        console.warn(error)
        await app.showAlert(findDocument(id)
            ? '未能写入原文档。请结束当前操作后，在插件中点击生成结果重试。'
            : '原文档已关闭，未写入其他图片。生成结果仍保留在插件中。')
    }
}
