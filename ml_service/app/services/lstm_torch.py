"""Fast inference path for the Bi-LSTM.

The saved Keras model masks padding (``mask_zero=True``). On the PyTorch backend,
Keras runs a masked LSTM as a Python loop over every time step, which takes
0.6-1.5 s for one review on CPU. With post-padding, masking is the same as
dropping the padded steps, so this module copies the Keras weights into
``torch.nn.LSTM`` and runs it on the unpadded tokens only. The tests check that
the outputs match the Keras model.
"""

import numpy as np
import torch
from torch import nn


class TorchBiLSTM(nn.Module):
    """Embedding -> bidirectional LSTM (last states, concatenated) -> dense -> sigmoid."""

    def __init__(self, keras_model):
        super().__init__()
        layers = {type(layer).__name__: layer for layer in keras_model.layers}
        emb, bi, dense = layers["Embedding"], layers["Bidirectional"], layers["Dense"]
        inner = bi.forward_layer
        if not (
            emb.mask_zero
            and bi.merge_mode == "concat"
            and inner.activation.__name__ == "tanh"
            and inner.recurrent_activation.__name__ == "sigmoid"
            and inner.use_bias
            and dense.activation.__name__ == "sigmoid"
        ):
            raise ValueError("unexpected Bi-LSTM architecture")

        def tensor(variable):
            return torch.as_tensor(np.asarray(variable.numpy()), dtype=torch.float32)

        self.embedding = nn.Embedding.from_pretrained(tensor(emb.embeddings), freeze=True)
        units = inner.units
        self.lstm = nn.LSTM(emb.output_dim, units, batch_first=True, bidirectional=True)
        # Keras and PyTorch use the same gate order (input, forget, cell, output).
        # Keras has one bias vector; PyTorch adds bias_ih and bias_hh, so bias_hh is zero.
        for suffix, cell in (("", bi.forward_layer.cell), ("_reverse", bi.backward_layer.cell)):
            getattr(self.lstm, f"weight_ih_l0{suffix}").data = tensor(cell.kernel).T.contiguous()
            getattr(self.lstm, f"weight_hh_l0{suffix}").data = tensor(cell.recurrent_kernel).T.contiguous()
            getattr(self.lstm, f"bias_ih_l0{suffix}").data = tensor(cell.bias)
            getattr(self.lstm, f"bias_hh_l0{suffix}").data = torch.zeros(4 * units)
        self.dense = nn.Linear(2 * units, 1)
        self.dense.weight.data = tensor(dense.kernel).T.contiguous()
        self.dense.bias.data = tensor(dense.bias)
        self.eval()

    @torch.inference_mode()
    def predict_proba(self, padded: np.ndarray) -> float:
        """Probability of the positive class for one post-padded sequence, shape (1, max_len)."""
        tokens = padded.reshape(-1)
        tokens = tokens[tokens != 0]
        if tokens.size == 0:
            # Every step masked: both LSTM states stay zero.
            features = torch.zeros(1, self.dense.in_features)
        else:
            x = self.embedding(torch.as_tensor(tokens, dtype=torch.long).unsqueeze(0))
            _, (h, _) = self.lstm(x)
            features = torch.cat([h[0], h[1]], dim=-1)
        return float(torch.sigmoid(self.dense(features)).reshape(-1)[0])
