package site.ajdgsu.musicparty

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.RecyclerView
import site.ajdgsu.musicparty.databinding.ItemServerBinding

/** 最近使用与扫描结果共用的简单列表。 */
class ServerAdapter(
    private val onPick: (String) -> Unit,
    private val onForget: ((String) -> Unit)?,
    private val showForget: Boolean
) : RecyclerView.Adapter<ServerAdapter.Holder>() {

    data class Item(val url: String, val meta: String, val isLan: Boolean)

    private val data = mutableListOf<Item>()
    val items: List<Item> get() = data

    fun submit(next: List<Item>) {
        val before = data.toList()
        if (before == next) return
        val diff = DiffUtil.calculateDiff(object : DiffUtil.Callback() {
            override fun getOldListSize() = before.size
            override fun getNewListSize() = next.size
            override fun areItemsTheSame(o: Int, n: Int) = before[o].url == next[n].url
            override fun areContentsTheSame(o: Int, n: Int) = before[o] == next[n]
        })
        data.clear()
        data.addAll(next)
        diff.dispatchUpdatesTo(this)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val b = ItemServerBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return Holder(b)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) = holder.bind(data[position])

    override fun getItemCount() = data.size

    inner class Holder(private val b: ItemServerBinding) : RecyclerView.ViewHolder(b.root) {
        fun bind(item: Item) {
            b.url.text = UrlNormalizer.display(item.url)
            b.meta.text = item.meta
            b.meta.visibility = if (item.meta.isBlank()) android.view.View.GONE else android.view.View.VISIBLE
            b.forget.visibility = if (showForget) android.view.View.VISIBLE else android.view.View.GONE
            b.target.setOnClickListener { onPick(item.url) }
            b.forget.setOnClickListener { onForget?.invoke(item.url) }
        }
    }
}
